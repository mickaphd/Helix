// What an Export section ends with, a graph's or a figure's: the format, the resolution of
// a raster image, then Save… and Copy. The format and resolution are this Mac's, never the
// project's: those of the last export, graph or figure.
import * as React from "react";
import { CheckIcon } from "@phosphor-icons/react";
import { Button } from "../../../ui/controls";
import { readStored, writeStored } from "../../../lib/stored";
import { EXPORT_FORMATS, isVector, RESOLUTIONS, type ExportFormat, type Resolution } from "../plot/graph-export";
import { Choice } from "./panel-controls";

const EXPORT_KEY = "helix.graph.export";
type ExportChoice = { format: ExportFormat; dpi: Resolution };
function readExport(): ExportChoice {
  const saved = readStored(EXPORT_KEY, (kept) => kept as Partial<ExportChoice> | null) ?? {};
  return {
    format: EXPORT_FORMATS.find((f) => f.value === saved.format)?.value ?? "png",
    dpi: RESOLUTIONS.find((dpi) => dpi === saved.dpi) ?? "300",
  };
}

export function ExportRows({
  disabled,
  onSave,
  onCopy,
}: {
  disabled: boolean;
  onSave: (format: ExportFormat, dpi: Resolution) => void;
  /** Copies the image; whether it was. */
  onCopy: (dpi: Resolution) => Promise<boolean>;
}) {
  const [exported, setExported] = React.useState(readExport);
  const choose = (choice: Partial<ExportChoice>) => {
    const next = { ...exported, ...choice };
    setExported(next);
    writeStored(EXPORT_KEY, next);
  };
  // Copy says so for a moment, once the image is on the clipboard (copied again: from then).
  const [copied, setCopied] = React.useState(0);
  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    if (await onCopy(exported.dpi)) setCopied((n) => n + 1);
  };
  return (
    <>
      <Choice label="Format" value={exported.format} onChange={(format) => choose({ format })} items={EXPORT_FORMATS} />
      {!isVector(exported.format) && (
        <Choice
          label="Resolution (DPI)"
          help="Pixels per inch of the image: 300 for most journals, 600 for finer detail."
          value={exported.dpi}
          onChange={(dpi) => choose({ dpi })}
          items={RESOLUTIONS.map((dpi) => ({ value: dpi, label: dpi }))}
        />
      )}
      <div className="mt-1.5 flex gap-2">
        <Button
          variant="accent"
          className="flex-1"
          disabled={disabled}
          onClick={() => onSave(exported.format, exported.dpi)}
        >
          Save…
        </Button>
        <Button className="flex-1" disabled={disabled} onClick={() => void copy()}>
          {copied ? (
            <>
              <CheckIcon className="size-4" />
              Copied
            </>
          ) : (
            "Copy"
          )}
        </Button>
      </div>
    </>
  );
}
