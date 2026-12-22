import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/design-audit.mjs', import.meta.url));

function run(...args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
}

function workspace(t, files) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'design-audit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return root;
}

function json(root, ...args) {
  const result = run(root, ...args, '--json');
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('inventories project guidance, theme sources and likely shared web and iOS components', t => {
  const root = workspace(t, {
    'DESIGN.md': 'Logos use the approved purple. Documentation must not be copied.',
    'apps/web/DESIGN.md': 'Web guidance',
    'apps/web/src/designTokens.ts': 'export const colors = { background: "#ae00ff" };',
    'apps/web/theme.json': '{ "brandColor": "#ae00ff" }',
    'apps/ios/Theme/palette.plist': '<plist />',
    'apps/web/src/components/Status.tsx': 'export const Status = () => <span />;',
    'apps/ios/UI/Status.swift': 'struct Status: View { var body: some View { Text("Status") } }',
    'apps/ios/UI/Loader.swift': 'struct Loader { let duration = 30 }',
    'apps/web/src/app.css': '.status { color: #123ABC; padding: 4px 8px; font-size:\n 14px; border-radius: 6px; }',
    'apps/ios/StatusScreen.swift': 'Button("OK") {}.frame(minHeight: 44).padding(.horizontal, 12)\nColor(red: 0.2, green: 0.3, blue: 0.4)\n.font(.system(size: 14)).cornerRadius(8)',
    'apps/mobile/status.tsx': '<Pressable hitSlop={8} style={{ fontSize: 14, color: theme.text, gap: 3 }} />',
    'apps/mobile/ui.ts': 'export { Button } from "./NativeButton";',
  });
  const report = json(root);
  assert.deepEqual(report.designDocs.items, ['DESIGN.md', 'apps/web/DESIGN.md']);
  assert.deepEqual(report.themeFiles.items, ['apps/ios/Theme/palette.plist', 'apps/web/theme.json', 'apps/web/src/designTokens.ts']);
  assert.deepEqual(report.sharedComponents.items, ['apps/ios/UI/Status.swift', 'apps/mobile/ui.ts', 'apps/web/src/components/Status.tsx']);
  const evidence = report.styleClues.items;
  assert.deepEqual(evidence.filter(item => item.path.endsWith('app.css')).map(({ line, kind, value }) => [line, kind, value]), [
    [1, 'color', '#123ABC'], [1, 'spacing', '4px 8px'], [1, 'typography', '14px'], [2, 'radius', '6px'],
  ]);
  assert.deepEqual(evidence.filter(item => item.path.endsWith('.swift')).map(({ line, kind, value }) => [line, kind, value]), [
    [1, 'touch-size', '44'], [1, 'spacing', '12'], [2, 'color', '0.2'], [3, 'typography', '14'], [3, 'radius', '8'],
  ]);
  assert.deepEqual(evidence.filter(item => item.path.endsWith('status.tsx')).map(({ kind, value }) => [kind, value]), [
    ['touch-size', '8'], ['typography', '14'], ['spacing', '3'],
  ]);
  assert.match(report.note, /brand colors/);
  assert.doesNotMatch(JSON.stringify(report), /Documentation must not be copied|#ae00ff/);
  assert.deepEqual(json(root, '--file', 'apps/web/theme.json').styleClues.items, [
    { path: 'apps/web/theme.json', line: 1, kind: 'color', property: 'brandColor', value: '#ae00ff' },
  ]);
});

test('--file limits style clues while repeated --component finds declarations and page use across the project', t => {
  const root = workspace(t, {
    'mobile/components/BillRow.tsx': 'export function BillRow() { return <View style={{ gap: 3 }} />; }',
    'mobile/pages/Today.tsx': 'import { BillRow } from "../components/BillRow";\nconst initial = <BillRow />;\nconst next = <BillRow />;\n<View style={{ gap: 20 }} />;',
    'web/components/BillRow.vue': '<template><div /></template>',
    'web/components/Other.tsx': 'export const BillRow = memo(Other);\nexport const BillRowLayout = () => null;',
    'ios/BillRowLayout.swift': 'struct BillRowLayout: View {}\n/*\nstruct BillRow: View {}\n*/',
    'ios/Standalone.swift': 'struct Standalone: View {}',
    'web/pages/Other.tsx': '<BillRowLayout />',
    'web/pages/Unused.tsx': '<OldBillRow />',
    'web/pages/Other.test.tsx': '<BillRow />',
    'web/app.css': 'button { min-height: 32px; }',
  });
  const report = json(root, '--component', 'BillRow', '--component', 'BillRowLayout', '--component', 'Standalone',
    '--file', './mobile/components/BillRow.tsx', '--file', 'web/app.css');
  const [billRow, layout, standalone] = report.components;
  assert.equal(billRow.potentialDuplicate, true);
  assert.deepEqual(billRow.definitions.items, [
    { path: 'mobile/components/BillRow.tsx', line: 1 }, { path: 'web/components/Other.tsx', line: 1 },
  ]);
  assert.deepEqual(billRow.matchingFiles.items, [{ path: 'web/components/BillRow.vue', line: 1 }]);
  assert.deepEqual(billRow.references.items, [{ path: 'mobile/pages/Today.tsx', line: 2 }]);
  assert.equal(layout.definitions.items.length, 2);
  assert.equal(standalone.potentialDuplicate, false);
  assert.deepEqual(report.styleClues.items.map(({ path: file, value }) => [file, value]), [
    ['mobile/components/BillRow.tsx', '3'], ['web/app.css', '32px'],
  ]);
});

test('skips links, excluded directories, private env paths, binary files and oversized sources', t => {
  const root = workspace(t, {
    '.env.local': 'PRIVATE=secret',
    '.git/index.ts': 'const BillRow = 1;',
    'designs/Reference.tsx': 'const BillRow = 1;',
    'node_modules/pkg/index.ts': 'const BillRow = 1;',
    'ios/DerivedData/Generated.swift': 'struct BillRow {}',
    'dist/index.ts': 'const BillRow = 1;',
    'src/huge.ts': 'const BillRow = 1;',
    'src/binary.ts': '\0const BillRow = 1;',
  });
  const outside = workspace(t, { 'BillRow.tsx': 'export function BillRow() {}' });
  symlinkSync(outside, path.join(root, 'external'));
  symlinkSync(path.join(outside, 'BillRow.tsx'), path.join(root, 'Linked.tsx'));
  truncateSync(path.join(root, 'src/huge.ts'), 800 * 1024);
  const report = json(root, '--component', 'BillRow');
  assert.equal(report.scan.oversize, 1);
  assert.equal(report.scan.binary, 1);
  assert.equal(report.scan.filesRead, 0);
  assert.deepEqual(report.components[0].definitions.items, []);
  for (const file of ['external/BillRow.tsx', 'Linked.tsx', '.env.local', 'dist/index.ts', 'absent.ts', '../BillRow.tsx', '/BillRow.tsx']) {
    const result = run(root, '--file', file);
    assert.equal(result.status, 1, file);
    assert.match(result.stderr, /--file/);
  }
  assert.equal(run(path.join(root, 'external')).status, 1);
});

test('reports result truncation in JSON and in the human-readable report', t => {
  const root = workspace(t, { 'app.css': '.row { gap: 2px; }\n'.repeat(113) });
  const report = json(root);
  assert.equal(report.styleClues.items.length, 100);
  assert.equal(report.styleClues.omitted, 13);
  const output = run(root);
  assert.equal(output.status, 0);
  assert.match(output.stdout, /app\.css:100 \[spacing\]/);
  assert.match(output.stdout, /13 more omitted/);
});

test('shows help, succeeds on an empty project, and explains argument errors', t => {
  const root = workspace(t, {});
  assert.match(run('--help').stdout, /--component NAME/);
  assert.equal(run('--help').status, 0);
  assert.equal(run(root).status, 0);
  assert.equal(json(root).styleClues.items.length, 0);
  for (const [args, message] of [
    [[], /project root is required/], [[root, '--component'], /requires a value/],
    [[root, '--component', 'A/B'], /Invalid component/], [[root, '--unknown'], /Unexpected argument/],
    [[path.join(root, 'missing')], /existing directory/],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
});
