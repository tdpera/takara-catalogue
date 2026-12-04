"use client";
/**
 * The 3D model (pilot): a Gaussian splat rebuilt from the turntable video, drawn with Spark on
 * three.js. Both libraries load only when this mounts (the 3D tab), so no other page pays for
 * them. Drag to turn, pinch or scroll to zoom; it turns slowly by itself unless reduced motion
 * is set. The file is centred and sized on the server (lib/model3d/splat.ts).
 */
import { useEffect, useRef, useState } from "react";

export function ModelViewer({ url, label, loadingText, failText }: { url: string; label: string; loadingText: string; failText: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    (async () => {
      try {
        const probe = document.createElement("canvas").getContext("webgl2");
        if (!probe) throw new Error("no WebGL2");
        const THREE = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        const { SparkRenderer, SplatMesh } = await import("@sparkjsdev/spark");
        const el = host.current;
        if (disposed || !el) return;
        const renderer = new THREE.WebGLRenderer({ antialias: false });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
        renderer.setSize(el.clientWidth, el.clientHeight);
        renderer.domElement.setAttribute("aria-hidden", "true");
        renderer.domElement.className = "absolute inset-0 size-full";
        el.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0xffffff);
        const camera = new THREE.PerspectiveCamera(35, el.clientWidth / el.clientHeight, 0.01, 100);
        camera.position.set(0, 0.6, 3.2);
        scene.add(new SparkRenderer({ renderer }));
        const mesh = new SplatMesh({ url, fileType: "splat" as never });
        // Reconstructions come out upside down (camera conventions): turn it the right way up.
        mesh.quaternion.set(1, 0, 0, 0);
        scene.add(mesh);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.enablePan = false;
        controls.minDistance = 0.8;
        controls.maxDistance = 6;
        controls.autoRotate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        controls.autoRotateSpeed = 1.2;
        controls.addEventListener("start", () => (controls.autoRotate = false));
        const ro = new ResizeObserver(() => {
          renderer.setSize(el.clientWidth, el.clientHeight);
          camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
          camera.updateProjectionMatrix();
        });
        ro.observe(el);
        renderer.setAnimationLoop(() => {
          controls.update();
          renderer.render(scene, camera);
        });
        cleanup = () => {
          ro.disconnect();
          renderer.setAnimationLoop(null);
          controls.dispose();
          mesh.dispose();
          renderer.dispose();
          renderer.domElement.remove();
        };
        await mesh.initialized;
        if (!disposed) setState("ready");
      } catch (e) {
        console.error("[3d] viewer:", e);
        if (!disposed) setState("failed");
      }
    })();
    return () => {
      disposed = true;
      cleanup();
    };
  }, [url]);

  return (
    <div ref={host} role="img" aria-label={label} className="absolute inset-0 bg-white" style={{ touchAction: "none" }}>
      {state !== "ready" && (
        <p role="status" className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">
          {state === "loading" ? loadingText : failText}
        </p>
      )}
    </div>
  );
}
