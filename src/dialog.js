import { byId, setHidden } from './dom.js';
import { resultCopy } from './match-flow.js';

const PAUSE = Object.freeze({
  title: 'Fight paused.',
  copy: 'Take a moment. Resume when you’re ready.',
  action: 'Resume',
  actionLabel: 'Resume game',
});

export function renderDialog(kind, { runtime, series }) {
  setHidden(byId('overlay'), !kind);
  byId('pause').setAttribute('aria-label', kind ? 'Resume game' : 'Pause game');
  if (!kind) return;
  const result = kind === 'result',
    pvp = runtime.mode === 'pvp';
  const { winner, endReason } = runtime.world;
  const content = result ? resultCopy({ winner, endReason, mode: runtime.mode, series }) : PAUSE;
  byId('overlay').dataset.kind = kind;
  byId('dialog-title').textContent = content.title;
  byId('dialog-copy').textContent = content.copy;
  if (content.announcement) byId('round-announcement').textContent = content.announcement;
  setHidden(byId('dialog-settings'), result);
  setHidden(byId('dialog-help'), result);
  setHidden(byId('help-grid'), pvp);
  setHidden(byId('pvp-help'), !pvp);
  setHidden(byId('dialog-footnote'), pvp);
  setHidden(
    byId('dialog-skip-coaching'),
    result || !runtime.coaching || runtime.coaching.step === 'done',
  );
  setHidden(byId('dialog-restart'), result);
  const resume = byId('resume');
  resume.textContent = content.action;
  resume.setAttribute('aria-label', content.actionLabel);
  resume.focus();
}
