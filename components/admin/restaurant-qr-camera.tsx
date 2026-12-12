"use client";

import { useEffect, useRef, useState } from "react";

type RestaurantQrDetector = { detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>> };
type BarcodeDetectorWindow = Window & { BarcodeDetector?: new (options: { formats: string[] }) => RestaurantQrDetector };

export function RestaurantQrCamera({ disabled, onScan }: { disabled: boolean; onScan: (token: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<RestaurantQrDetector | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  function stopCamera() {
    if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
    scanTimerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    detectorRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActive(false);
  }

  useEffect(() => () => {
    if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  async function scanFrame() {
    const video = videoRef.current;
    const detector = detectorRef.current;
    if (!video || !detector || !streamRef.current) return;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      scanTimerRef.current = window.setTimeout(() => void scanFrame(), 250);
      return;
    }
    try {
      const detections = await detector.detect(video);
      const token = detections.find((detection) => detection.rawValue.trim())?.rawValue.trim();
      if (token) {
        stopCamera();
        onScan(token);
        return;
      }
    } catch (cause) {
      setError(cause instanceof Error ? `Could not read the QR code: ${cause.message}` : "Could not read the QR code.");
      stopCamera();
      return;
    }
    scanTimerRef.current = window.setTimeout(() => void scanFrame(), 250);
  }

  async function startCamera() {
    setError("");
    const Detector = (window as BarcodeDetectorWindow).BarcodeDetector;
    if (!Detector) {
      setError("Camera QR scanning is not supported in this browser. Use a scanner keyboard or paste the pass token instead.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is unavailable. Use a scanner keyboard or paste the pass token instead.");
      return;
    }

    setStarting(true);
    try {
      const detector = new Detector({ formats: ["qr_code"] });
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      detectorRef.current = detector;
      video.srcObject = stream;
      await video.play();
      setActive(true);
      void scanFrame();
    } catch (cause) {
      stopCamera();
      setError(cause instanceof Error ? `Could not open the camera: ${cause.message}` : "Could not open the camera.");
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="space-y-2">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        aria-label="Restaurant QR scanner camera"
        className={`${active ? "block" : "hidden"} max-h-64 w-full rounded-lg bg-black object-cover`}
      />
      <button
        type="button"
        disabled={disabled || starting}
        onClick={() => active ? stopCamera() : void startCamera()}
        className="w-full rounded-lg border border-forest px-3 py-2 text-[10px] font-semibold text-forest transition hover:bg-mint disabled:opacity-50"
      >
        {starting ? "Opening camera…" : active ? "Stop camera scanner" : "Open camera scanner"}
      </button>
      {error && <p role="alert" className="text-[10px] text-red-700">{error}</p>}
    </div>
  );
}
