// The view's zoom, in the desk's corner over it, a graph's or a figure's: shown while it
// isn't 100 %, a click puts it back.
export function ZoomPill({ zoom, reset }: { zoom: number; reset: () => void }) {
  if (zoom === 1) return null;
  return (
    <button
      type="button"
      onClick={reset}
      title="Reset zoom to 100%"
      className="absolute right-3 bottom-3 z-20 rounded-full bg-black/70 px-2.5 py-1 text-small text-white hover:bg-black/80"
    >
      {Math.round(zoom * 100)}%
    </button>
  );
}
