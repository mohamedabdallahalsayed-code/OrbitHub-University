'use strict';
const path = require('node:path').posix;
const { invalid } = require('./core.cjs');
const { redactText } = require('../github.js');
const images = /\.(png|jpe?g|svg|gif|webp|ico)$/i;
const documents = /\.(md|pdf|docx|pptx)$/i;
const keep = /^(readme(?:\..*)?|license(?:\..*)?|copying(?:\..*)?|contributing(?:\..*)?|changelog(?:\..*)?|security(?:\..*)?)$/i;
const sensitive = /(^|\/)(\.git|\.github|\.ssh|\.aws|\.gnupg)(\/|$)|(^|\/)(\.env|\.npmrc|\.pypirc|\.netrc|\.git-credentials|kubeconfig|service.account|id_rsa|id_dsa|id_ecdsa|id_ed25519|credentials)(\.|\/|$)|\.(pem|key|p12|pfx|jks|keystore)$/i;
const junk = /(^|\/)(\.DS_Store|Thumbs\.db)$|\.(log|tmp)$/i;
const shaOk = value => typeof value === 'string' && /^[a-f\d]{40}$/i.test(value);
const protectedPath = value => sensitive.test(value) || redactText(value) !== value;
function safePath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024 &&
    !/[\\\x00-\x1f\x7f]/.test(value) && !value.split('/').some(p => !p || p === '.' || p === '..' || /^\.git$/i.test(p));
}
function discover(tree) {
  if (!Array.isArray(tree)) throw invalid('Cannot inspect the repository tree.');
  const all = new Set(tree.filter(e => safePath(e.path)).map(e => e.path.toLowerCase()));
  const candidates = [], warnings = [];
  for (const entry of tree) {
    const name = entry.path;
    if (entry.type !== 'blob' || entry.mode !== '100644' || !safePath(name) || !shaOk(entry.sha) || protectedPath(name)) continue;
    if (junk.test(name)) {
      candidates.push({ type: 'delete', path: name, sha: entry.sha, mode: entry.mode, reason: 'Tracked temporary or system file. Review before deleting.' });
    } else if (!name.includes('/') && !keep.test(name) && (images.test(name) || documents.test(name))) {
      const folder = images.test(name) ? 'assets' : 'docs', target = folder + '/' + name;
      if (all.has(target.toLowerCase()) || tree.some(e => e.path.toLowerCase() === folder && e.type !== 'tree')) {
        warnings.push(name + ' cannot move because the destination exists.');
      } else candidates.push({ type: 'move', path: target, from: name, sha: entry.sha, mode: entry.mode, reason: 'Organize a root file.' });
    }
  }
  return { candidates, warnings };
}
function key(op) { return op.type === 'move' ? op.from : op.path; }
function selectedOperations(tree, selected) {
  const { candidates, warnings } = discover(tree);
  if (!Array.isArray(selected) || selected.length > 80) throw invalid('Select at most 80 organization operations.');
  const seen = new Set();
  const operations = selected.map(item => {
    const found = candidates.find(c => c.type === item?.type && key(c) === item.path);
    if (!found || seen.has(key(found).toLowerCase())) throw invalid('An organization operation is unavailable or duplicated.');
    seen.add(key(found).toLowerCase());
    return { ...found };
  });
  return { operations, warnings };
}
function rewriteLinks(text, oldPath, newPath, moves) {
  const changes = [];
  const rewrite = url => {
    const split = url.search(/[?#]/), raw = split < 0 ? url : url.slice(0, split), suffix = split < 0 ? '' : url.slice(split);
    if (!raw || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(raw)) return url;
    const root = raw.startsWith('/');
    if (root && !/\.md$/i.test(oldPath)) return url;
    let decoded;
    try { decoded = decodeURIComponent(raw); } catch { return url; }
    const target = path.normalize(root ? decoded.slice(1) : path.join(path.dirname(oldPath), decoded));
    if (!safePath(target)) return url;
    const mapped = moves.get(target) || target;
    if (mapped === target && path.dirname(oldPath) === path.dirname(newPath)) return url;
    const relative = root ? '/' + mapped : path.relative(path.dirname(newPath), mapped) || '.';
    const encoded = relative.split('/').map(p => p === '..' || p === '.' ? p : encodeURIComponent(p)).join('/') + suffix;
    if (encoded !== url) changes.push({ from: raw, to: encoded.slice(0, encoded.length - suffix.length) });
    return encoded;
  };
  let fenced = false;
  const output = text.split('\n').map(line => {
    if (/^ {0,3}(?:```|~~~)/.test(line)) { fenced = !fenced; return line; }
    if (fenced) return line;
    const segments = line.split(/(`[^`]*`)/g);
    return segments.map((part, index) => {
      if (index % 2) return part;
      return part.replace(/(\!?\[[^\]\n]*\]\()([^\s)]+)(\))/g, (_, a, url, b) => a + rewrite(url) + b)
        .replace(/^(\s{0,3}\[[^\]]+\]:\s*)(\S+)/, (_, a, url) => a + rewrite(url))
        .replace(/(\b(?:href|src)\s*=\s*)(["'])([^"']+)\2/gi, (_, a, q, url) => a + q + rewrite(url) + q);
    }).join('');
  }).join('\n');
  return { content: output, changes: changes.slice(0, 100), truncated: changes.length > 100 };
}
async function prepare(tree, selected, readBlob, hasSecrets) {
  const { operations, warnings } = selectedOperations(tree, selected);
  const moves = new Map(operations.filter(o => o.type === 'move').map(o => [o.from, o.path]));
  if (moves.size) {
    const linkFiles = tree.filter(e => e.type === 'blob' && e.mode === '100644' && safePath(e.path) && !protectedPath(e.path) &&
      (/^readme\.md$/i.test(e.path) || /\.html?$/i.test(e.path) || (moves.has(e.path) && /\.md$/i.test(e.path))));
    if (linkFiles.length > 30 || linkFiles.some(e => !Number.isSafeInteger(e.size) || e.size > 131072) ||
        linkFiles.reduce((n, e) => n + e.size, 0) > 2097152) throw invalid('Link review exceeds safe limits. Deselect moves or organize manually.');
    for (const entry of linkFiles) {
      const before = await readBlob(entry);
      if (hasSecrets({ content: before }, []).length) throw invalid('A link file contains a credential-like pattern. Review it manually.');
      const move = operations.find(o => o.type === 'move' && o.from === entry.path);
      const result = rewriteLinks(before, entry.path, move?.path || entry.path, moves);
      if (result.truncated) throw invalid('Too many link changes to preview safely.');
      if (result.content !== before) {
        if (move) { move.content = result.content; move.changes = result.changes; }
        else operations.push({ type: 'update', path: entry.path, sha: entry.sha, mode: entry.mode, content: result.content, changes: result.changes });
      }
    }
  }
  const deleted = operations.filter(o => o.type === 'delete');
  if (deleted.length) {
    const ignore = tree.find(e => e.path === '.gitignore' && e.type === 'blob' && e.mode === '100644');
    if (ignore && ignore.size <= 131072) {
      const before = await readBlob(ignore);
      if (hasSecrets({ content: before }, []).length) throw invalid('The ignore file requires manual review.');
      const patterns = [...new Set(deleted.map(o => /\.log$/i.test(o.path) ? '*.log' : /\.tmp$/i.test(o.path) ? '*.tmp' : path.basename(o.path)))];
      const additions = patterns.filter(p => !before.split(/\r?\n/).includes(p));
      if (additions.length) operations.push({ type: 'update', path: '.gitignore', sha: ignore.sha, mode: ignore.mode,
        content: before.replace(/\s*$/, '') + '\n' + additions.join('\n') + '\n', changes: additions.map(p => ({ add: p })) });
    } else warnings.push('No editable .gitignore was available. Add ignore rules manually.');
  }
  return { operations, warnings };
}
function validate(tree, operations) {
  const entries = new Map(tree.map(e => [e.path.toLowerCase(), e]));
  const candidates = discover(tree).candidates;
  const used = new Set();
  const claim = p => {
    if (!safePath(p) || protectedPath(p) || used.has(p.toLowerCase())) throw invalid('Protected or conflicting operation path.');
    used.add(p.toLowerCase());
  };
  for (const op of operations) {
    claim(op.path);
    if (op.type === 'create') {
      if (entries.has(op.path.toLowerCase()) || !['README.md', 'LICENSE', '.gitignore', 'SECURITY.md', 'CONTRIBUTING.md'].includes(op.path) ||
          (op.mode !== undefined && op.mode !== '100644') ||
          typeof op.content !== 'string' || op.content.length > 100000) throw invalid('Invalid file creation.');
    } else if (op.type === 'move' || op.type === 'delete') {
      if (op.type === 'move') claim(op.from);
      const candidate = candidates.find(c => c.type === op.type && c.path === op.path && c.from === op.from && c.sha === op.sha);
      if (!candidate || candidate.mode !== '100644' || op.mode !== candidate.mode ||
          (op.content !== undefined && (typeof op.content !== 'string' || op.content.length > 131072))) throw invalid('Invalid organization operation.');
    } else if (op.type === 'update') {
      const entry = entries.get(op.path.toLowerCase());
      if (!entry || entry.path !== op.path || entry.sha !== op.sha || entry.mode !== '100644' ||
          (op.mode !== undefined && op.mode !== '100644') ||
          !(/^(readme\.md|\.gitignore)$/i.test(op.path) || /\.html?$/i.test(op.path)) ||
          typeof op.content !== 'string' || op.content.length > 131072) throw invalid('Invalid link or ignore update.');
    } else throw invalid('Unknown operation.');
  }
}
function treeEntries(operations) {
  return operations.flatMap(op => {
    if (op.type === 'move') return [{ path: op.from, mode: op.mode, type: 'blob', sha: null },
      { path: op.path, mode: op.mode, type: 'blob', ...(op.content === undefined ? { sha: op.sha } : { content: op.content }) }];
    if (op.type === 'delete') return [{ path: op.path, mode: op.mode, type: 'blob', sha: null }];
    return [{ path: op.path, mode: op.mode || '100644', type: 'blob', content: op.content }];
  });
}
module.exports = { safePath, discover, prepare, validate, treeEntries, rewriteLinks };
