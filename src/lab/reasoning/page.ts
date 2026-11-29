import { $, $$, FILM, mobile, runWhileVisible, scrollStory } from '../kit/story';
import { filmRig } from '../kit/film';
import { ReasoningScene } from './scene';
import { amount, cases, modes, prompt, trace, type Beat, type Fact, type InvoiceCase, type Mode } from './invoice';

const chapters = [
  null,
  { mode: 'quick', invoice: cases[0] },
  { mode: 'reasoning', invoice: cases[0] },
  { mode: 'reasoning', invoice: cases[2] },
  { mode: 'rule', invoice: cases[0] },
] satisfies ({ mode: Mode; invoice: InvoiceCase } | null)[];

function createDesk(root: HTMLElement, done?: (beat: Beat) => void) {
  const canvas = $<HTMLCanvasElement>('[data-canvas]', root)!;
  const scene = new ReasoningScene(canvas);
  const readout = $('[data-readout]', root)!;
  const modeLabel = $('[data-mode-label]', root)!;
  const lineLabel = $('[data-line-label]', root)!;
  const line = $('[data-line]', root)!;
  const answer = $('[data-answer]', root)!;
  const progress = $('[data-beats]', root)!;
  const cards = $$('[data-fact]', root);
  const values = cards.map((card) => $('[data-amount]', card)!);

  new ResizeObserver(() => {
    scene.resize();
    scene.draw();
  }).observe(canvas);

  function reset(invoice: InvoiceCase) {
    scene.cancel();
    scene.load(invoice, 'quick');
    cards.forEach((card, i) => {
      const n = amount(card.dataset.fact as Fact, invoice);
      card.dataset.state = n === null ? 'missing' : '';
      values[i].textContent = n === null ? 'Missing' : String(n);
    });
    modeLabel.textContent = 'Three records';
    lineLabel.textContent = 'Question';
    line.textContent = prompt;
    answer.hidden = true;
    readout.dataset.tone = '';
    progress.style.transform = 'scaleX(0)';
    scene.draw();
  }

  function play(mode: Mode, invoice: InvoiceCase, animate: boolean) {
    reset(invoice);
    scene.load(invoice, mode);
    const beats = trace(mode, invoice);
    animate &&= !scene.reduce;
    beats.forEach((beat, i) => {
      const show = () => {
        scene.show(beat, !animate);
        if (beat.fact && amount(beat.fact, invoice) !== null) {
          const card = cards.find((item) => item.dataset.fact === beat.fact);
          if (card) card.dataset.state = 'read';
        }
        modeLabel.textContent = modes.find((item) => item.id === mode)!.label;
        lineLabel.textContent = mode === 'rule' ? 'App rule' : 'Example model run';
        line.textContent = beat.line;
        progress.style.transform = `scaleX(${(i + 1) / beats.length})`;
        if (beat.answer) {
          answer.textContent = beat.answer;
          answer.hidden = false;
          readout.dataset.tone = beat.tone ?? '';
          done?.(beat);
        }
      };
      if (animate) scene.after(0.18 + i * 0.88, show);
      else show();
    });
    scene.draw();
  }

  return { scene, play, reset };
}

const stage = $('[data-reasoning-story]');
const storyDesk = stage && $('[data-desk]', stage);
if (stage && storyDesk) {
  const desk = createDesk(storyDesk);
  const replay = $<HTMLButtonElement>('[data-story-replay]', stage)!;
  const stepReadout = $('[data-story-step]', stage)!;
  const story = scrollStory({
    stage, scene: desk.scene,
    focusY: () => mobile() ? Math.round(innerHeight * 0.82) : Math.round(innerHeight * 0.5),
    show(i, forward) {
      const step = chapters[i];
      replay.hidden = !step;
      stepReadout.textContent = `${i + 1} / ${chapters.length}`;
      if (step) desk.play(step.mode, step.invoice, forward);
      else desk.reset(cases[0]);
    },
  });
  replay.addEventListener('click', () => {
    const step = chapters[story.current()];
    if (step) desk.play(step.mode, step.invoice, true);
  });
  // Film: the timeline moves the walkthrough. One cue: ['step', n] plays chapter n.
  if (FILM) filmRig(desk.scene, (c) => c[1] === 'step' && story.goto(c[2] as number));
}

const sandbox = $('[data-reasoning-sandbox]');
const sandboxDesk = sandbox && $('[data-desk]', sandbox);
if (sandbox && sandboxDesk) {
  const form = $<HTMLFormElement>('form', sandbox)!;
  const run = $<HTMLButtonElement>('[data-run]', form)!;
  const status = $('[data-run-status]', sandbox)!;
  const desk = createDesk(sandboxDesk, (beat) => {
    run.textContent = 'Run again';
    status.textContent = `${beat.answer}. ${beat.line}`;
  });
  const selection = () => {
    const fields = new FormData(form);
    return {
      invoice: cases.find((item) => item.id === fields.get('receipt')) ?? cases[0],
      mode: modes.find((item) => item.id === fields.get('method'))?.id ?? 'quick',
    };
  };
  const reset = () => {
    run.textContent = 'Run the invoice';
    status.textContent = '';
    desk.reset(selection().invoice);
  };
  reset();
  runWhileVisible(sandboxDesk, desk.scene);
  form.addEventListener('change', reset);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const { invoice, mode } = selection();
    run.textContent = 'Restart run';
    status.textContent = '';
    desk.play(mode, invoice, true);
    if (mobile() && sandboxDesk.getBoundingClientRect().bottom > innerHeight) {
      sandboxDesk.scrollIntoView({ block: 'center', behavior: desk.scene.reduce ? 'instant' : 'smooth' });
    }
  });
  // Firefox can restore radio selections when navigating back to this page.
  window.addEventListener('pageshow', (event) => { if (!event.persisted) reset(); });
}
