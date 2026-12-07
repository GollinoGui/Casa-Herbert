"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp, ScanBarcode } from "lucide-react";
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

type NativeDetector = { detect(source: ImageBitmapSource): Promise<{ rawValue: string }[]> };
type NativeDetectorClass = {
  new (options?: { formats: string[] }): NativeDetector;
  getSupportedFormats?: () => Promise<string[]>;
};

const NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"];

/** Leitor nativo (Chrome/Android). No Chrome do Windows ele existe mas não lê nenhum formato. */
async function nativeDetector(): Promise<NativeDetector | null> {
  const Detector = (window as unknown as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const supported = (await Detector.getSupportedFormats?.()) ?? NATIVE_FORMATS;
    const formats = NATIVE_FORMATS.filter((f) => supported.includes(f));
    return formats.length ? new Detector({ formats }) : null;
  } catch {
    return null;
  }
}

/** Foco contínuo e um pouco de zoom: dá para segurar o celular mais longe, onde a lente foca. */
async function tuneTrack(track: MediaStreamTrack | undefined) {
  if (!track?.getCapabilities) return;
  const caps = track.getCapabilities() as MediaTrackCapabilities & {
    focusMode?: string[];
    zoom?: { min: number; max: number };
  };
  const wanted: Record<string, unknown>[] = [];
  if (caps.focusMode?.includes("continuous")) wanted.push({ focusMode: "continuous" });
  if (caps.zoom && caps.zoom.max >= 1.5) wanted.push({ zoom: Math.min(2, caps.zoom.max) });
  for (const c of wanted) {
    try {
      await track.applyConstraints({ advanced: [c] } as MediaTrackConstraints);
    } catch {
      // câmera não aceitou; segue sem
    }
  }
}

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

  const detector = await nativeDetector();
  if (detector) {
    try {
      const found = await detector.detect(image instanceof ImageBitmap ? image : toCanvas(image, 0, 0, width, height, 1600));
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

async function detectNative(detector: NativeDetector, video: HTMLVideoElement) {
  try {
    return (await detector.detect(video))[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}

/** Alterna entre a faixa do meio (onde fica a linha vermelha) e o quadro inteiro. */
function decodeFrame(
  reader: { decodeFromCanvas(canvas: HTMLCanvasElement): { getText(): string } },
  video: HTMLVideoElement,
  frame: number
) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  const canvas = frame % 2 === 0 ? toCanvas(video, 0, h * 0.25, w, h * 0.5, 1280) : toCanvas(video, 0, 0, w, h, 1280);
  try {
    return reader.decodeFromCanvas(canvas).getText();
  } catch {
    return null;
  }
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
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef(0);
  const [mode, setMode] = useState<"camera" | "idle">("idle");
  const [manual, setManual] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function stop() {
    sessionRef.current++;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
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
    const session = ++sessionRef.current;
    const alive = () => session === sessionRef.current;
    setMode("camera");
    try {
      // Resolução alta: no padrão (640x480) as barras finas viram borrão.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (!alive()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      void tuneTrack(stream.getVideoTracks()[0]);

      await new Promise((r) => requestAnimationFrame(r));
      const video = videoRef.current;
      if (!video || !alive()) return;
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      const native = await nativeDetector();
      const zxing = native
        ? null
        : new (await import("@zxing/browser")).BrowserMultiFormatReader(await readerHints(true));

      let frame = 0;
      const tick = async () => {
        if (!alive()) return;
        if (video.readyState >= 2 && video.videoWidth) {
          const code = native ? await detectNative(native, video) : decodeFrame(zxing!, video, frame++);
          if (code && alive()) {
            navigator.vibrate?.(60);
            finish(code);
            return;
          }
        }
        setTimeout(tick, 120);
      };
      void tick();
    } catch {
      if (!alive()) return;
      stop();
      setError("Não foi possível abrir a câmera. Confira a permissão do navegador ou use uma foto.");
    }
  }

  async function readPhoto(file: File) {
    setBusy(true);
    setError(null);
    try {
      const code = await decodePhoto(file);
      if (code) finish(code);
      else
        setError(
          "Não consegui ler o código nesta foto. As barras precisam sair nítidas: toque no código para focar antes de fotografar, ou digite os números que ficam embaixo dele."
        );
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
            <p className="absolute inset-x-0 bottom-2 text-center text-xs text-snow/80">Aponte para o código · se borrar, afaste um pouco</p>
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
            <ScanBarcode size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/70" />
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
