import { useCallback, useRef, useState } from 'react';
import sampleText from '../public/sample-policy.json?raw';
import sampleV2Text from '../public/sample-policy-v2.json?raw';
import { exportPolicyJson, findGaps, finalize, parsePolicyJson, type BulkRow, type GapReport, type Policy, type Transaction } from './engine';
import { download, readPolicyFile } from './files';
import { BulkTab } from './components/BulkTab';
import { GapsTab } from './components/GapsTab';
import { HelpContent } from './components/HelpTab';
import { RulesTab } from './components/RulesTab';
import { TesterTab } from './components/TesterTab';
import { Modal } from './components/common';
import { ExportHelp, LoadPanel } from './components/LoadPanel';

type Tab = 'test' | 'gaps' | 'rules' | 'bulk';
const TABS: { id: Tab; label: string }[] = [
  { id: 'test', label: 'Test' },
  { id: 'gaps', label: 'Find gaps' },
  { id: 'rules', label: 'Rules' },
  { id: 'bulk', label: 'Bulk' },
];

const SAMPLE_NAME = 'Sample';

const DEFAULT_TX: Transaction = {
  initiator: 'API: Payments Service',
  source: { type: 'VAULT', id: 'Payments' },
  destination: { type: 'UNMANAGED', id: 'Vendor Payout Wallet', subType: 'EXTERNAL' },
  dstAddressType: 'WHITELISTED',
  asset: 'USDT_ERC20',
  amount: 150000,
  txType: 'TRANSFER',
};

export default function App() {
  const [policy, setPolicyRaw] = useState<Policy>(() => parsePolicyJson(sampleText));
  const [origin, setOrigin] = useState(SAMPLE_NAME);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>('test');
  const [tx, setTx] = useState<Transaction>(DEFAULT_TX);
  const [report, setReport] = useState<GapReport | null>(null);
  const [bulk, setBulk] = useState<BulkRow[] | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [exportHelpOpen, setExportHelpOpen] = useState(false);
  const [userLoaded, setUserLoaded] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [loadError, setLoadError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const label = useCallback((id: string) => policy.labels[id] ?? id, [policy.labels]);

  const loadPolicy = (p: Policy, name: string, own = false) => {
    setUserLoaded(own);
    setPolicyRaw(p);
    setOrigin(name);
    setDirty(false);
    setReport(null);
    setLoadError('');
    setPolicyOpen(false);
    setPasteText('');
    const first = p.rules.find((r) => r.txType === 'TRANSFER');
    if (first) setTx((t) => ({ ...t, initiator: first.initiators.find((i) => i !== '*') ?? '(unknown initiator)' }));
  };
  const setPolicy = (p: Policy) => {
    setPolicyRaw(finalize({ ...p, warnings: p.warnings.filter((w) => !/rule\(s\)|mixed amount|NATIVE amounts|no rules/.test(w)) }));
    setDirty(true);
    setReport(null);
  };
  const onFile = async (f: File) => {
    try {
      loadPolicy(await readPolicyFile(f), f.name, true);
    } catch (e) {
      setLoadError(`Could not load ${f.name}: ${(e as Error).message}`);
      setPolicyOpen(true);
    }
  };
  const onPaste = () => {
    try {
      loadPolicy(parsePolicyJson(pasteText), 'Pasted JSON', true);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  };
  const replay = (t: Transaction) => {
    setTx(t);
    setTab('test');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const runGaps = (highAmount: number, pattern: string) => {
    let sensitivePattern = pattern;
    try {
      new RegExp(pattern);
    } catch {
      sensitivePattern = '';
    }
    setReport(findGaps(policy, { highAmount, sensitivePattern, label }));
  };
  const ruleNotes = policy.rules.filter((r) => r.notes.length).length;
  const noteCount = policy.warnings.length;
  const isDemo = !userLoaded;
  const isSampleData = origin.startsWith(SAMPLE_NAME);
  const openChange = () => { setLoadError(''); setPolicyOpen(true); };

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <h1>TAP Policy Simulator</h1>
          <p className="tagline">Test Fireblocks transaction authorization rules and find gaps before they reach production.</p>
        </div>
        <div className="policy-ctl">
          <span className="policy-label">Policy</span>
          <span className="policy-name" title={policy.sourceFormat}>
            {origin}
            {dirty ? ' (edited)' : ''} · {policy.rules.length} rule{policy.rules.length === 1 ? '' : 's'}
          </span>
          {isSampleData && <span className="demo-tag">Demo policy, made-up data</span>}
          <button className="link" onClick={openChange}>Change</button>
          {noteCount > 0 && (
            <button className="link subtle" onClick={() => setNotesOpen(!notesOpen)} aria-expanded={notesOpen}>
              {noteCount} note{noteCount > 1 ? 's' : ''}
            </button>
          )}
        </div>
      </header>

      {notesOpen && noteCount > 0 && (
        <div className="notes-panel">
          <ul>{policy.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          {ruleNotes > 0 && <p className="muted small">{ruleNotes} rule(s) also have notes; see the Rules tab.</p>}
        </div>
      )}

      {isDemo && (
        <LoadPanel
          isEmpty={policy.rules.length === 0}
          onFile={onFile}
          onChoose={() => fileRef.current?.click()}
          onPaste={openChange}
          onExportHelp={() => setExportHelpOpen(true)}
        />
      )}
      {loadError && !policyOpen && <div className="notice error">{loadError}</div>}

      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'gaps' && report && <span className="count">{report.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length}</span>}
          </button>
        ))}
      </nav>

      <main>
        {tab === 'test' && <TesterTab policy={policy} tx={tx} setTx={setTx} label={label} step={isDemo ? 2 : undefined} hint={isDemo && isSampleData ? 'Try it with the demo policy below, or load your own rules above.' : null} />}
        {tab === 'gaps' && <GapsTab policy={policy} report={report} run={runGaps} label={label} replay={replay} step={isDemo ? 2 : undefined} />}
        {tab === 'rules' && <RulesTab policy={policy} setPolicy={setPolicy} label={label} hits={report?.ruleFirstHits} />}
        {tab === 'bulk' && <BulkTab policy={policy} rows={bulk} setRows={setBulk} label={label} replay={replay} />}
      </main>

      <footer>
        <p>Runs entirely in your browser. Nothing is uploaded. Independent tool, not affiliated with or endorsed by Fireblocks. No warranty.</p>
        <p>
          <button className="link" onClick={() => setHelpOpen(true)}>How it works</button>
          <span className="sep">·</span>
          <button className="link" onClick={() => setExportHelpOpen(true)}>Exporting from Fireblocks</button>
          <span className="sep">·</span>
          <a href="./sample-policy.json" download>Sample policy</a>
          <span className="sep">·</span>
          <a href="./tap-rules-template.xlsx" download>Rules template</a>
          <span className="sep">·</span>
          MIT licence
        </p>
      </footer>

      <input ref={fileRef} type="file" accept=".json,.csv,.xlsx,.xls,application/json,text/csv" hidden data-testid="policy-file" onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) onFile(f);
        e.target.value = '';
      }} />

      {policyOpen && (
        <Modal title="Policy" onClose={() => setPolicyOpen(false)}>
          <div className="policy-modal">
            <p className="muted">
              Currently loaded: <strong>{origin}{dirty ? ' (edited)' : ''}</strong>, {policy.rules.length} rules, {policy.sourceFormat}. Files are read locally and never uploaded.
            </p>
            {loadError && <p className="error">{loadError}</p>}
            <div className="option-row">
              <div>
                <h4>Upload a file</h4>
                <p className="muted small">Fireblocks policy JSON (legacy TAP rules or Policy Editor V2), or the CSV / XLSX template. <button className="link" onClick={() => { setPolicyOpen(false); setExportHelpOpen(true); }}>How to export</button></p>
              </div>
              <button className="btn primary" onClick={() => fileRef.current?.click()}>Choose file</button>
            </div>
            <div className="option-block">
              <h4>Paste JSON</h4>
              <textarea className="code" rows={6} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder='{"rules": [ ... ]}' />
              <div className="right"><button className="btn" onClick={onPaste} disabled={!pasteText.trim()}>Load pasted JSON</button></div>
            </div>
            <div className="option-row">
              <div>
                <h4>Samples</h4>
                <p className="muted small">Made-up policies to explore with.</p>
              </div>
              <div className="btn-row">
                <button className="btn" onClick={() => loadPolicy(parsePolicyJson(sampleText), SAMPLE_NAME)}>Sample (legacy)</button>
                <button className="btn" onClick={() => loadPolicy(parsePolicyJson(sampleV2Text), `${SAMPLE_NAME} V2`)}>Sample (V2)</button>
                <button className="btn" onClick={() => loadPolicy({ rules: [], labels: {}, warnings: [], sourceFormat: 'empty' }, 'Empty policy')}>Empty</button>
              </div>
            </div>
            <div className="option-row">
              <div>
                <h4>Templates and export</h4>
                <p className="muted small">Fill in a template instead of exporting from Fireblocks, or save the current (edited) policy.</p>
              </div>
              <div className="btn-row">
                <a className="btn" href="./tap-rules-template.xlsx" download>XLSX template</a>
                <a className="btn" href="./tap-rules-template.csv" download>CSV template</a>
                <button className="btn" onClick={() => download('tap-policy-export.json', exportPolicyJson(policy), 'application/json')}>Export JSON</button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {exportHelpOpen && (
        <Modal title="How do I export my policy from Fireblocks?" onClose={() => setExportHelpOpen(false)}>
          <ExportHelp />
        </Modal>
      )}

      {helpOpen && (
        <Modal title="How it works" wide onClose={() => setHelpOpen(false)}>
          <HelpContent />
        </Modal>
      )}
    </div>
  );
}
