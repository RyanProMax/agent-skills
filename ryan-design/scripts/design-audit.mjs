#!/usr/bin/env node
import { constants, closeSync, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync } from 'node:fs';
import path from 'node:path';

const usage = `Usage: node scripts/design-audit.mjs <project-root> [--component NAME]... [--file RELATIVE_PATH]... [--json]
       node scripts/design-audit.mjs --help

Inventory DESIGN.md, theme/token files and likely shared UI components.
--component searches declarations and references across the project.
--file limits style clues to these files. Theme/token sources are otherwise skipped for clues.
Results are bounded static review evidence. Follow DESIGN.md, including documented brand exceptions.`;

const limits = Object.freeze({ entries: 40_000, fileBytes: 512 * 1024, totalBytes: 48 * 1024 * 1024, results: 100 });
const excluded = new Set([
  'node_modules', 'bower_components', 'vendor', 'pods', 'carthage', 'build', 'dist', 'out', 'target',
  'deriveddata', 'coverage', 'designs', 'storybook-static', 'xcassets', 'assets.xcassets', 'test-results',
]);
const sourceFile = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|html?|css|scss|sass|less|swift|m|mm|xib|storyboard)$/i;
const themeFile = /(?:^|[._-])(?:themes?|tokens?)(?=[._/-]|$)/i;
const themeDirectory = /^(?:themes?|design[-_]?tokens?|tokens)$/i;
const themeExtension = /\.(?:jsonc?|ya?ml|toml|plist|xml)$/i;
const sharedDirectory = /^(?:components?|ui|shared|common|design[-_]?system|kit|controls?)$/i;
const sharedEntry = /^(?:ui|controls?|components?|design[-_]?system)\.[jt]sx?$/i;
const testFile = /(?:^|\/)(?:__tests__|__mocks__|tests?|fixtures)(?:\/|$)|\.(?:test|spec|stories)\.[^.]+$/i;
const generatedFile = /(?:\.min\.[^.]+|\.generated\.[^.]+|\.d\.ts)$/i;
const ignoredLine = /^\s*(?:\/\/|\/\*|\*|<!--)/;

function excludedName(name) {
  return name.startsWith('.') || excluded.has(name.toLowerCase()) || /\.(?:xcassets|framework|xcodeproj|xcworkspace)$/i.test(name);
}

function isTheme(relative) {
  const parts = relative.split('/');
  const filename = parts.pop();
  const name = filename.replace(/([a-z\d])([A-Z])/g, '$1-$2');
  return (sourceFile.test(filename) || themeExtension.test(filename))
    && (themeFile.test(name) || parts.some(part => themeDirectory.test(part)));
}

function parseArgs(args) {
  const options = { components: new Set(), files: new Set(), json: false };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') {
      options.json = true;
    } else if (arg === '--component' || arg === '--file') {
      const value = args[++i];
      if (!value || value.startsWith('-')) throw new Error(`${arg} requires a value`);
      if (arg === '--component') {
        if (!/^[A-Za-z_$][\w$-]{0,79}$/.test(value)) throw new Error(`Invalid component name: ${value}`);
        options.components.add(value);
      } else {
        const parts = value.split(/[\\/]/);
        if (path.isAbsolute(value) || /^[A-Za-z]:/.test(value) || parts.includes('..') || value.includes('\\')) {
          throw new Error(`--file must be a relative path inside the project: ${value}`);
        }
        options.files.add(path.posix.normalize(value).replace(/\/$/, ''));
      }
    } else if (arg.startsWith('-') || options.root) {
      throw new Error(`Unexpected argument: ${arg}`);
    } else {
      options.root = path.resolve(arg);
    }
  }
  if (!options.root) throw new Error('A project root is required');
  if (options.components.size > 20 || options.files.size > 50) throw new Error('Use at most 20 components and 50 files');
  return options;
}

function validateFile(root, relative) {
  let current = root;
  const parts = relative.split('/');
  for (const [index, name] of parts.entries()) {
    if (excludedName(name)) throw new Error(`--file points to an excluded path: ${relative}`);
    current = path.join(current, name);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat || stat.isSymbolicLink() || (index < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())) {
      throw new Error(`--file must be a regular file without symlinks: ${relative}`);
    }
  }
  if ((!sourceFile.test(relative) && !isTheme(relative)) || generatedFile.test(relative)) {
    throw new Error(`Unsupported style source: ${relative}`);
  }
}

function* projectFiles(root, scan) {
  const directories = [''];
  while (directories.length && !scan.entryLimitReached) {
    const relative = directories.pop();
    const absolute = path.join(root, relative);
    const children = [];
    try {
      if (realpathSync(absolute) !== absolute) continue;
      const directory = opendirSync(absolute);
      try {
        for (let entry = directory.readSync(); entry; entry = directory.readSync()) {
          if (scan.entries === limits.entries) {
            scan.entryLimitReached = true;
            break;
          }
          scan.entries += 1;
          if (!excludedName(entry.name) && (entry.isFile() || entry.isDirectory())) children.push(entry);
        }
      } finally {
        directory.closeSync();
      }
    } catch {
      scan.unreadable += 1;
    }
    children.sort((a, b) => a.name < b.name ? -1 : Number(a.name > b.name));
    const subdirectories = [];
    for (const entry of children) {
      const child = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) subdirectories.push(child);
      else yield child;
    }
    directories.push(...subdirectories.reverse());
  }
}

function readSource(root, relative, scan) {
  const absolute = path.join(root, relative);
  let fd;
  try {
    if (realpathSync(absolute) !== absolute) return null;
    fd = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile()) return null;
    if (stat.size > limits.fileBytes) {
      scan.oversize += 1;
      return null;
    }
    if (scan.bytes + stat.size > limits.totalBytes) {
      scan.byteBudgetSkipped += 1;
      return null;
    }
    const buffer = Buffer.alloc(stat.size);
    for (let offset = 0; offset < buffer.length;) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) {
        scan.unreadable += 1;
        return null;
      }
      scan.bytes += count;
      offset += count;
    }
    if (buffer.includes(0)) {
      scan.binary += 1;
      return null;
    }
    scan.filesRead += 1;
    return buffer.toString('utf8');
  } catch {
    scan.unreadable += 1;
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function results() {
  return { items: [], omitted: 0 };
}

function add(result, item) {
  if (result.items.length < limits.results) result.items.push(item);
  else result.omitted += 1;
}

function componentSearch(name) {
  const exact = name.replace(/[$]/g, '\\$&');
  const identifier = `(?<![\\w$-])${exact}(?![\\w$-])`;
  return {
    name,
    reference: new RegExp(identifier),
    declaration: new RegExp(`\\b(?:function\\s*\\*?|class|struct|enum|object)\\s+${identifier}|\\b(?:const|let|var)\\s+${identifier}\\s*(?=[:=])`),
    definitions: results(),
    references: results(),
    matchingFiles: results(),
    definitionFiles: 0,
  };
}

const number = String.raw`-?(?:\d{1,12}(?:\.\d{1,12})?|\.\d{1,12})`;
const length = String.raw`${number}(?:px|pt|rem|em|vh|vw|%)?(?![\w.$%])`;
const color = String.raw`(?:#[\da-fA-F]{8}|#[\da-fA-F]{6}|#[\da-fA-F]{4}|#[\da-fA-F]{3})(?![\w-])|(?:rgba?|hsla?)\([\d.,% /+-]{1,70}\)|0x[\da-fA-F]{6,8}(?![\w])`;

function styleProperty(name, value) {
  return new RegExp(String.raw`(?<![\w$-])(${name})['"]?\s*[:=]\s*(?:\{\s*)?['"]?(${value})`, 'gi');
}

const styleRules = [
  ['color', styleProperty(String.raw`[\w-]{0,45}color|background|fill|stroke|tint`, color)],
  ['color', new RegExp(String.raw`\b(?:UI)?Color\s*\(\s*(red|white|hue|hex)\s*:\s*(0x[\da-fA-F]{1,16}|"#[\da-fA-F]{3,8}"|${number})(?![\w.])`, 'g')],
  ['spacing', styleProperty(String.raw`padding[\w-]{0,30}|margin[\w-]{0,30}|(?:row-?|column-?)?gap|spacing`, String.raw`${length}(?:[ \t]{1,12}${length}){0,3}`)],
  ['typography', styleProperty('font-?size|line-?height|letter-?spacing', length)],
  ['radius', styleProperty(String.raw`(?:border[\w-]{0,30})?radius|corner-?radius`, length)],
  ['touch-size', styleProperty('(?:min-?)?(?:width|height)|hitSlop|minTargetSize', length)],
  ['spacing', new RegExp(String.raw`\.(padding)\s*\(\s*(?:\.[\w]+\s*,\s*)?(${number})(?![\w.])`, 'g')],
  ['typography', new RegExp(String.raw`\.(system)\s*\(\s*size\s*:\s*(${number})(?![\w.])`, 'g')],
  ['radius', new RegExp(String.raw`\.(cornerRadius)\s*\(\s*(${number})(?![\w.])`, 'g')],
];

function inspectSource(source, relative, report, searches, collectStyles) {
  const lines = source.split(/\r?\n/);
  const filename = path.posix.basename(relative, path.posix.extname(relative));
  const definitions = new Set();
  const references = new Map();
  const control = /<\s*(?:button|a|input|select|Pressable|Touchable\w*|Button)\b|\b(?:Button|UIControl|UIButton)\s*[(.{]|\b(?:onPress|hitSlop|onTapGesture)\b/i.test(source);
  let inComment = '';
  for (const [index, line] of lines.entries()) {
    if (inComment) {
      if (line.includes(inComment)) inComment = '';
      continue;
    }
    if (ignoredLine.test(line)) {
      const start = line.trimStart();
      const end = start.startsWith('/*') ? '*/' : start.startsWith('<!--') ? '-->' : '';
      if (end && !start.includes(end, 2)) inComment = end;
      continue;
    }
    const location = { path: relative, line: index + 1 };
    for (const search of searches) {
      if (search.declaration.test(line)) {
        definitions.add(search.name);
        add(search.definitions, location);
      } else if (search.reference.test(line)) {
        const previous = references.get(search.name);
        const isImport = /^\s*(?:import|export)\b/.test(line);
        if (!previous || (previous.isImport && !isImport)) references.set(search.name, { location, isImport });
      }
    }
    if (!collectStyles) continue;
    // Include a short continuation for multiline properties without attaching evidence to the next line.
    const continued = lines.slice(index, index + 3).join('\n');
    const clues = [];
    for (const [kind, rule] of styleRules) {
      for (const match of continued.matchAll(rule)) {
        if (match.index >= line.length) break;
        const [, property, value] = match;
        if (kind === 'touch-size' && !/hitSlop|minTargetSize/i.test(property)
          && (!control || /%|v[hw]/i.test(value) || Number.parseFloat(value) <= 0)) continue;
        clues.push({ index: match.index, kind, property, value });
      }
    }
    clues.sort((a, b) => a.index - b.index);
    for (const { kind, property, value } of clues) add(report.styleClues, { ...location, kind, property, value });
  }
  for (const search of searches) {
    if (definitions.has(search.name)) search.definitionFiles += 1;
    else if (filename === search.name) add(search.matchingFiles, { path: relative, line: 1 });
    const reference = references.get(search.name);
    if (reference) add(search.references, reference.location);
  }
}

function audit(options) {
  if (!lstatSync(options.root, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`Project root must be an existing directory, not a symlink: ${options.root}`);
  }
  const root = realpathSync(options.root);
  for (const file of options.files) validateFile(root, file);
  const searches = [...options.components].map(componentSearch);
  const scan = { entries: 0, filesRead: 0, bytes: 0, oversize: 0, binary: 0, unreadable: 0, byteBudgetSkipped: 0, entryLimitReached: false };
  const report = {
    root, limits, scan, styleFiles: [...options.files],
    note: 'Static review clues only. Use DESIGN.md and its documented exceptions, including brand colors. Check touch sizes in the rendered UI.',
    designDocs: results(), themeFiles: results(), sharedComponents: results(), components: searches, styleClues: results(),
  };
  function inspect(relative) {
    const parts = relative.split('/');
    const filename = parts.pop();
    if (filename === 'DESIGN.md') add(report.designDocs, relative);
    const source = sourceFile.test(relative) && !generatedFile.test(relative);
    const theme = isTheme(relative) && !generatedFile.test(relative);
    if (theme && !testFile.test(relative)) add(report.themeFiles, relative);
    if (!source && !(theme && options.files.has(relative))) return;
    const applicationCode = source && !testFile.test(relative);
    const uiEntry = sharedEntry.test(filename);
    const shared = applicationCode && !theme && (uiEntry || parts.some(part => sharedDirectory.test(part)));
    const collectStyles = options.files.size ? options.files.has(relative) : applicationCode && !theme;
    if (!shared && !collectStyles && (!applicationCode || !searches.length)) return;
    const content = readSource(root, relative, scan);
    if (content === null) return;
    if (shared && (uiEntry || /\.(?:jsx|tsx|vue|svelte|astro)$/i.test(filename)
      || /\b(?:struct|class)\s+\w+[^\n{]*:\s*(?:[\w.]+,\s*)*(?:View|UIView|UIControl)\b/.test(content))) {
      add(report.sharedComponents, relative);
    }
    if ((applicationCode && searches.length) || collectStyles) {
      inspectSource(content, relative, report, applicationCode ? searches : [], collectStyles);
    }
  }
  for (const relative of options.files) inspect(relative);
  for (const relative of projectFiles(root, scan)) {
    if (!options.files.has(relative)) inspect(relative);
  }
  report.components = searches.map(({ name, definitions, references, matchingFiles, definitionFiles }) => ({
    name, definitions, references, matchingFiles, potentialDuplicate: definitionFiles + matchingFiles.items.length + matchingFiles.omitted > 1,
  }));
  return report;
}

function printReport(report) {
  console.log(`Design audit: ${report.root}\n${report.note}`);
  function printResults(title, result, format) {
    console.log(`\n${title} (${result.items.length + result.omitted})`);
    for (const item of result.items) console.log(`  ${format(item)}`);
    if (result.omitted) console.log(`  … ${result.omitted} more omitted`);
  }
  const asPath = item => item;
  const location = item => `${item.path}:${item.line}`;
  printResults('DESIGN.md', report.designDocs, asPath);
  printResults('Theme/token files', report.themeFiles, asPath);
  printResults('Likely shared components', report.sharedComponents, asPath);
  for (const component of report.components) {
    console.log(`\nComponent ${component.name}${component.potentialDuplicate ? ' (possible same-name implementations)' : ''}`);
    printResults('Declarations', component.definitions, location);
    printResults('Matching filenames without a detected declaration', component.matchingFiles, location);
    printResults('References in application source', component.references, location);
  }
  printResults('Literal style clues', report.styleClues, item => `${location(item)} [${item.kind}] ${item.property} = ${item.value}`);
  const { entries, filesRead, oversize, unreadable, binary, byteBudgetSkipped, entryLimitReached } = report.scan;
  console.log(`\nScanned ${entries} entries, read ${filesRead} source files. Skipped ${oversize} oversized, ${binary} binary, ${unreadable} unreadable and ${byteBudgetSkipped} over the byte budget.${entryLimitReached ? ' Entry limit reached.' : ''}`);
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') console.log(usage);
  else {
    const options = parseArgs(args);
    const report = audit(options);
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else printReport(report);
  }
} catch (error) {
  console.error(`design-audit: ${error.message}\nUse --help for usage.`);
  process.exitCode = 1;
}
