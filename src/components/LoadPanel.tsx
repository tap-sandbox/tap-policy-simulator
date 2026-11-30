import { useState, type DragEvent } from 'react';

export function LoadPanel({ isEmpty, onFile, onChoose, onPaste, onExportHelp }: {
  isEmpty: boolean;
  onFile: (f: File) => void;
  onChoose: () => void;
  onPaste: () => void;
  onExportHelp: () => void;
}) {
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  };
  return (
    <section className="load-panel" aria-labelledby="load-title">
      <div className="load-text">
        <div className="step"><span className="step-num">1</span> Load rules</div>
        <h2 id="load-title">Load your TAP rules</h2>
        <p>Upload the policy you exported from Fireblocks (JSON), or use our CSV/XLSX template.</p>
        <p className="demo-line">
          {isEmpty ? 'No rules loaded yet.' : "You're testing a demo policy. Load your own to test your rules."}
        </p>
        <div className="load-links">
          <button className="link" onClick={onPaste}>Paste JSON</button>
          <span className="sep">·</span>
          <a className="link" href="./tap-rules-template.xlsx" download>Download template</a>
          <span className="sep">·</span>
          <button className="link" onClick={onExportHelp}>How do I export my policy from Fireblocks?</button>
        </div>
      </div>
      <div
        className={`dropzone${over ? ' over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        data-testid="dropzone"
      >
        <button className="btn primary" onClick={onChoose}>Upload policy</button>
        <span className="muted small">or drop a .json, .csv or .xlsx file here</span>
        <span className="muted small">Read in your browser. Never uploaded.</span>
      </div>
    </section>
  );
}

export function ExportHelp() {
  return (
    <div className="export-help">
      <p>You can export your TAP policy from the Fireblocks console or via the Fireblocks API. See the Fireblocks documentation for details.</p>
      <h4>No export available?</h4>
      <p>Copy your rules into the CSV/XLSX template (one row per rule, in the same order) and upload that.</p>
      <h4>Keeping your policy private</h4>
      <ol>
        <li>Your file is read only in this browser. Nothing is uploaded or stored.</li>
        <li>Closing or refreshing the page clears it.</li>
        <li>If you share results or files with others, replace vault, user and group names or ids with placeholders first.</li>
      </ol>
    </div>
  );
}
