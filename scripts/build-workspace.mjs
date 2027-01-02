import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parse } from 'acorn';
import { minify } from 'terser';

const folder = new URL('../src/legacy/', import.meta.url);
const files = (await readdir(folder)).filter(file => file.endsWith('.js')).sort();
const cities = JSON.parse(await readFile(new URL('../src/server/cities.json', import.meta.url), 'utf8'));
const sources = { 'cities.js': 'var studyCities = ' + JSON.stringify(Object.keys(cities).join('|')) + ".split('|');" };
for (const file of files) {
  sources[file] = await readFile(new URL(file, folder), 'utf8');
  parse(sources[file], { ecmaVersion: 5 });
}
const tablet = new URL('../public/tablet/', import.meta.url);
for (const name of ['app.js', 'console-clock.js', 'device-link.js', 'console.js']) {
  sources[name] = await readFile(new URL(name, tablet), 'utf8');
  parse(sources[name], { ecmaVersion: 5 });
}
// Only rename private ES5 methods within the same bundle. Keep persisted fields,
// public browser interfaces and server wire formats intact.
const helpers = /^(?:calendarTime|timerAction|manualSession|startTimer|updateLap|dateAt|timeAt|rows|duration|summary|reconcile|invalid|completeTask|localSettings|exportState|readBackup|mergeBackup|createWorkspace|openEditor|subjectName|choices|redraw|updateMeasureButton|createDeviceLink|createClock|bindSwipe|checkPairing|archivedSubjects|archivedTopics|historyArchived|studyPeriod|taskPriority|calendarDate|resourceSearch|taskSubject|studyMode|studyRank|taskSearch|freeMode|resourceView|timerSetup|subjectTitle|toolset|splitView|redrawDashboard|createPlanner|manualRecord|subjectLabel|taskViewId|localPreferences|assignTopic|loadSession|runAction|stateOf|createFlaps|renderFlaps|canFlip|heatSubject|record|planning|metric|upcoming|important|fresh|copy|links|quiet|heading|editor|navigate|swipeTile|studyLow|studyHigh|tiles|outgoing|incoming|launch|change|element|card|digits|frame|timeout|archive|node|append|button|edit|field|row|empty|running|fullscreen|roundUp|ready|enter|render|shell|seed|stale|tick)$/;
// Give the shared browser globals short local names in the generated ES5 bundle.
const body = Object.values(sources).join('\n;\n')
  .replace(/\.(getAttribute|setAttribute)\('aria-label'(?=[,)])/g, '.$1(ariaLabel')
  .replace(/\.addEventListener\('click',/g, '.addEventListener(clickEvent,')
  .replace(/\.textContent\b/g, '[textContentKey]')
  .replace(/\.preventDefault\(\)/g, '[preventKey]()')
  .replace(/\.setAttribute\(/g, '[setAttr](')
  .replace(/\.addEventListener\(/g, '[listen](');
const bundle = '(function(window,document){\nvar ariaLabel = "aria-label", clickEvent = "click", listen = "addEventListener", textContentKey = "textContent", preventKey = "preventDefault", setAttr = "setAttribute";\n'
  + body + '\n}(window,document));';
const { code } = await minify(bundle, {
  ecma: 5, toplevel: true, compress: { passes: 3 }, mangle: { properties: { regex: helpers } }
});
parse(code, { ecmaVersion: 5 });
await writeFile(new URL('../public/tablet/workspace.js', import.meta.url), code + '\n');
// Preserve descendant selectors, media queries and whitespace inside calc() expressions.
const styles = await Promise.all(['console.css', 'workspace.css'].map(file => readFile(new URL(file, tablet), 'utf8')));
const css = styles.join('\n').replace(/\s+/g, ' ').replace(/\s*([{},;])\s*/g, '$1').replace(/: /g, ':').replace(/;}/g, '}');
await writeFile(new URL('deck.css', tablet), css + '\n');

// Drop indentation between block tags, keeping whitespace inside text.
const versions = { 'deck.css': css, 'workspace.js': code };
const html = (await readFile(new URL('index.html', folder), 'utf8')).replace(
  /"\/tablet\/(deck\.css|workspace\.js)"/g,
  (_, asset) => '"/tablet/' + asset + '?v=' + createHash('sha256').update(versions[asset]).digest('hex').slice(0, 10) + '"',
);
// Keep button types in forms and retain the width/height used by legacy inputs.
const shortHtml = html.replace(/<form\b[\s\S]*?<\/form>|<button\b[^>]*>/g, tag =>
  tag.startsWith('<button') ? tag.replace(' type="button"', '') : tag);
await writeFile(new URL('index.html', tablet), shortHtml.replace(/>\s*\n\s*</g, '><')
  .replace(/<\/option>(?=<(?:option\b|\/select>))/g, '')
  .replace(/<[a-z][^<>]*>/gi, tag => tag.replace(/ (id|class|role|for|value|type|rel|charset|aria-[\w-]+|data-[\w-]+)="([\w-]+)"/g, ' $1=$2')).trim() + '\n');
