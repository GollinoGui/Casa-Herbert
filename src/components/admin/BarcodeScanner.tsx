"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp, ScanBarcode } from "lucide-react";
import type { IScannerControls } from "@zxing/browser";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";

async function readerHints(tryHarder: boolean) {
  const { BarcodeFormat, DecodeHintType } = await import("@zxing/library");
  const hints = new Map<number, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF,
  ]);
  if (tryHarder) hints.set(DecodeHintType.TRY_HARDER, true);
  return hints;
}

type NativeDetector = { detect(source: ImageBitmap | HTMLCanvasElement): Promise<{ rawValue: string }[]> };

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/**
 * Foto de celular tem ~12 MP com o código pequeno no meio: o ZXing direto nela quase nunca acha.
 * Primeiro o leitor nativo (Chrome/Android), depois o ZXing em tamanhos menores, na foto
 * inteira e num recorte do centro (TRY_HARDER já tenta o código deitado).
 */
async function decodePhoto(file: File): Promise<string | null> {
  const image = await loadBitmap(file);
  const width = image.width;
  const height = image.height;

  const Detector = (window as unknown as { BarcodeDetector?: new () => NativeDetector }).BarcodeDetector;
  if (Detector) {
    try {
      const found = await new Detector().detect(image instanceof ImageBitmap ? image : toCanvas(image, 0, 0, width, height, 1600));
      if (found[0]?.rawValue) return found[0].rawValue;
    } catch {
      // segue para o ZXing
    }
  }

  const { BrowserMultiFormatReader } = await import("@zxing/browser");
  const reader = new BrowserMultiFormatReader(await readerHints(true));
  const crops: [number, number, number, number][] = [
    [0, 0, width, height],
    [width * 0.15, height * 0.25, width * 0.7, height * 0.5],
  ];
  for (const [sx, sy, sw, sh] of crops) {
    for (const maxSide of [1280, 800, 1920]) {
      try {
        return reader.decodeFromCanvas(toCanvas(image, sx, sy, sw, sh, maxSide)).getText();
      } catch {
        // não achou neste tamanho/recorte
      }
    }
  }
  return null;
}

function toCanvas(image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

interface BarcodeScannerProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  title?: string;
}

/**
 * Lê código de barras pela câmera (ao vivo), por uma foto já tirada ou digitado.
 * Leitor USB/Bluetooth também funciona: ele "digita" no campo e manda Enter.
 * A biblioteca (ZXing) só é carregada quando o leitor abre.
 */
export function BarcodeScanner({ open, onClose, onDetected, title = "Ler código de barras" }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const [mode, setMode] = useState<"camera" | "idle">("idle");
  const [manual, setManual] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function stop() {
    controlsRef.current?.stop();
    controlsRef.current = null;
    setMode("idle");
  }

  useEffect(() => {
    if (!open) {
      stop();
      return;
    }
    setManual("");
    setError(null);
    // Celular abre direto na câmera; no computador o normal é leitor USB ou foto.
    if (window.matchMedia("(pointer: coarse)").matches) void startCamera();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function finish(code: string) {
    const clean = code.trim();
    if (!clean) return;
    stop();
    onDetected(clean);
  }

  async function startCamera() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Este navegador não libera a câmera aqui. Use uma foto ou digite o código.");
      return;
    }
    setMode("camera");
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader(await readerHints(false));
      // espera o <video> montar
      await new Promise((r) => requestAnimationFrame(r));
      controlsRef.current = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } } },
        videoRef.current ?? undefined,
        (result) => {
          if (result) {
            navigator.vibrate?.(60);
            finish(result.getText());
          }
        }
      );
    } catch {
      setMode("idle");
      setError("Não foi possível abrir a câmera. Confira a permissão do navegador ou use uma foto.");
    }
  }

  async function readPhoto(file: File) {
    setBusy(true);
    setError(null);
    try {
      const code = await decodePhoto(file);
      if (code) finish(code);
      else setError("Não achei um código nesta foto. Tente de mais perto, com o código reto e bem iluminado.");
    } catch {
      setError("Não consegui abrir esta foto. Tente outra ou digite o código.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={title} widthClassName="max-w-md">
      <div className="space-y-4">
        {mode === "camera" ? (
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline />
            <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80 shadow-[0_0_12px_rgba(239,68,68,0.8)]" />
            <p className="absolute inset-x-0 bottom-2 text-center text-xs text-snow/80">Aponte para o código de barras</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" onClick={startCamera}>
              <Camera size={16} /> Câmera
            </Button>
            <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
              <ImageUp size={16} /> {busy ? "Lendo..." : "Foto"}
            </Button>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void readPhoto(file);
          }}
        />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            finish(manual);
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <ScanBarcode size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/40" />
            <Input
              autoFocus={mode !== "camera"}
              inputMode="numeric"
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="Ou digite / use o leitor"
              aria-label="Código de barras"
              className="pl-9"
            />
          </div>
          <Button type="submit" disabled={!manual.trim()}>
            OK
          </Button>
        </form>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {mode === "camera" ? (
          <button type="button" onClick={stop} className="text-xs font-medium text-brand-moss hover:underline">
            Fechar câmera
          </button>
        ) : null}
      </div>
    </Modal>
  );
}
