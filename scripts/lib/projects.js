'use strict';
// Read and write projects.yaml, keeping the comments people wrote in it.

const fs = require('fs');
const { PROJECTS_FILE, fail } = require('./common');

function loadYaml() {
  try {
    return require('yaml');
  } catch {
    fail(
      'The Ladybird helpers are not installed yet.',
      'Type /qa-setup and I will install them for you.'
    );
  }
}

const HEADER = `# Registry of every project QA can test.
# Claude fills this in when you add a project and confirms it with you.
# You can edit it by hand too; keep the indentation as it is.
#
# Fields:
#   name        short name, also the folder name in workspace/
#   repo        git address to clone from
#   branch      which branch to test (blank = the default branch)
#   type        web | android | ios | mixed
#   stack       what the project is built with (detected automatically)
#   install     command that installs the project's dependencies
#   start       command that starts it locally ({port} is filled in for you)
#   port        preferred local port (a free one is picked if it's taken)
#   urls        local / staging / prod addresses
#   prod_extra_hosts  other production domains (API, payments) that must stay read-only
#   app_id      android / ios app identifiers (phones, phase 2+)
#   checks      which checks are on: e2e (click-through), code (code review), coverage (tests)
#   test_command / coverage_command  the project's OWN test tools
#   test_accounts_note  where to find test logins (never the passwords themselves)
#   confirmed   true once QA has checked these details

`;

function readDoc() {
  const YAML = loadYaml();
  let text = '';
  try {
    text = fs.readFileSync(PROJECTS_FILE, 'utf8');
  } catch {
    text = HEADER + 'projects: []\n';
  }
  const doc = YAML.parseDocument(text);
  if (doc.errors && doc.errors.length) {
    fail(
      `projects.yaml has a formatting mistake: ${doc.errors[0].message.split('\n')[0]}`,
      'Undo your last manual change to projects.yaml, or ask me to fix it.'
    );
  }
  if (!doc.get('projects')) doc.set('projects', doc.createNode([]));
  return doc;
}

function listProjects() {
  const doc = readDoc();
  const list = doc.toJS().projects || [];
  return Array.isArray(list) ? list : [];
}

function getProject(name, { required = true } = {}) {
  const list = listProjects();
  const p =
    list.find((x) => x.name === name) ||
    list.find((x) => x.name && x.name.toLowerCase() === String(name).toLowerCase()) ||
    list.find((x) => x.repo && x.repo === name);
  if (!p && required) {
    const names = list.map((x) => x.name).join(', ') || 'none yet';
    fail(`I can't find a project called "${name}".`, `Known projects: ${names}. Run /qa and choose "Add new" to add it.`);
  }
  return p;
}

function saveProject(project) {
  const doc = readDoc();
  const seq = doc.get('projects');
  const items = seq.items || [];
  const idx = items.findIndex((n) => n.get && n.get('name') === project.name);
  if (idx === -1) {
    seq.add(doc.createNode(project));
  } else {
    // Merge into the existing node so hand-written comments survive.
    const node = items[idx];
    for (const [k, v] of Object.entries(project)) {
      if (v === undefined) node.delete(k);
      else node.set(k, doc.createNode(v));
    }
  }
  write(doc);
}

function setField(name, dottedKey, value) {
  const doc = readDoc();
  const seq = doc.get('projects');
  const node = (seq.items || []).find((n) => n.get && n.get('name') === name);
  if (!node) fail(`I can't find a project called "${name}".`, 'Run /qa and choose "Add new".');
  const keys = dottedKey.split('.');
  node.setIn(keys, value);
  write(doc);
}

function removeProject(name) {
  const doc = readDoc();
  const seq = doc.get('projects');
  const idx = (seq.items || []).findIndex((n) => n.get && n.get('name') === name);
  if (idx > -1) seq.delete(idx);
  write(doc);
  return idx > -1;
}

function write(doc) {
  // Always write the readable block style (one field per line).
  const YAML = loadYaml();
  YAML.visit(doc, {
    Map(_, node) {
      node.flow = false;
    },
    Seq(_, node) {
      node.flow = node.items.length === 0 || node.items.every((i) => YAML.isScalar(i));
    },
  });
  let text = doc.toString({ lineWidth: 0 });
  if (!text.startsWith('#')) text = HEADER + text;
  fs.writeFileSync(PROJECTS_FILE, text);
}

module.exports = { listProjects, getProject, saveProject, setField, removeProject, HEADER };
