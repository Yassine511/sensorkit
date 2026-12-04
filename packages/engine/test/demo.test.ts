// Prints worked examples used in docs/DESIGN.md. Run: npx vitest run test/demo.test.ts
import { it } from 'vitest';
import { butterworth, butterworthChain, designDivider, ecgScenario, evaluate, inputSnrDb, notch2, optimalFixedResistor, sweep, wienerReference, antiAliasPlan, formatEng } from '../src/index';

it('worked examples', () => {
  const d = designDivider({ vInMax: 5, vAdcFullScale: 3.3 }).best!;
  console.log('divider 5V->3.3V', formatEng(d.r1, 'Ω'), formatEng(d.r2, 'Ω'), d.ratio.toFixed(4), d.vOutMaxWorstCase.toFixed(3), formatEng(d.rThevenin, 'Ω'));
  const f = optimalFixedResistor(1e3, 100e3);
  console.log('fsr rf', f.ideal, f.chosen, f.swingChosen.toFixed(3));
  const sc = ecgScenario({ mainsHz: 50, fs: 1000, duration: 6 });
  const cands = [];
  for (const nh of [1, 2]) for (const nl of [2, 4]) for (const hp of [0.3, 0.5, 1, 2]) for (const lp of [25, 35, 40, 60]) for (const notch of [false, true])
    cands.push({ params: { nh, nl, hp, lp, notch }, sections: [...butterworth('highpass', nh, hp), ...butterworth('lowpass', nl, lp), ...(notch ? [notch2(50, 0.25)] : [])] });
  const r = sweep(cands, sc);
  console.log('snr in', inputSnrDb(sc).toFixed(2), 'best', JSON.stringify(r.best.params), r.best.snrDb.toFixed(2), 'wiener', wienerReference(sc).snrDb.toFixed(2));
  const ad = evaluate([...butterworth('highpass', 2, 0.5), ...butterworth('lowpass', 2, 40)], sc);
  console.log('AD8232 cardiac 0.5-40 (2+2):', ad.snrDb.toFixed(2));
  console.log('AA plan', JSON.stringify(antiAliasPlan({ fs: 500, bandHz: 40, bits: 12, fullScale: 3.3 })));
  console.log(butterworthChain('lowpass', 4, 40).map((s) => s.label + ' ' + s.components.map((c) => c.ref + '=' + formatEng(c.value, c.unit)).join(', ')).join('\n'));
});
