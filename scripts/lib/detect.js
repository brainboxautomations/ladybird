'use strict';
// Look at a cloned project and work out what it is and how to run it.
// Only READS files inside app/.

const fs = require('fs');
const path = require('path');

const exists = (...p) => fs.existsSync(path.join(...p));
const readJsonSafe = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};

function packageManager(dir, pkg) {
  const declared = pkg && typeof pkg.packageManager === 'string' ? pkg.packageManager.split('@')[0] : '';
  if (exists(dir, 'pnpm-lock.yaml') || declared === 'pnpm') return 'pnpm';
  if (exists(dir, 'yarn.lock') || declared === 'yarn') return 'yarn';
  if (exists(dir, 'bun.lockb') || exists(dir, 'bun.lock') || declared === 'bun') return 'bun';
  return 'npm';
}

function installCommand(pm, dir) {
  // Lockfile-respecting installs never rewrite the project's files.
  if (pm === 'npm') return exists(dir, 'package-lock.json') ? 'npm ci' : 'npm install --no-save --no-package-lock';
  if (pm === 'yarn') return 'yarn install --frozen-lockfile';
  if (pm === 'pnpm') return 'pnpm install --frozen-lockfile';
  if (pm === 'bun') return 'bun install --frozen-lockfile';
  return 'npm install';
}

function runScript(pm, script, extra = '') {
  const base = pm === 'npm' ? `npm run ${script}` : `${pm} run ${script}`;
  if (!extra) return base;
  return pm === 'npm' ? `${base} -- ${extra}` : `${base} ${extra}`;
}

const FRAMEWORKS = [
  // [dependency, label, default port, how to pass the port]
  ['next', 'Next.js', 3000, '-p {port}'],
  ['nuxt', 'Nuxt', 3000, '--port {port}'],
  ['@sveltejs/kit', 'SvelteKit', 5173, '--port {port} --strictPort'],
  ['astro', 'Astro', 4321, '--port {port}'],
  ['@remix-run/dev', 'Remix', 3000, '--port {port}'],
  ['@angular/core', 'Angular', 4200, '--port {port}'],
  ['react-scripts', 'Create React App', 3000, ''],
  ['gatsby', 'Gatsby', 8000, '-p {port}'],
  ['@vue/cli-service', 'Vue CLI', 8080, '--port {port}'],
  ['vite', 'Vite', 5173, '--port {port} --strictPort'],
  ['express', 'Express (Node server)', 3000, ''],
  ['fastify', 'Fastify (Node server)', 3000, ''],
  ['@nestjs/core', 'NestJS (Node server)', 3000, ''],
];

function detectNode(dir, pkg) {
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const scripts = pkg.scripts || {};
  const pm = packageManager(dir, pkg);
  const notes = [];

  // Mobile frameworks
  let mobile = null;
  if (deps.expo) mobile = 'Expo (React Native)';
  else if (deps['react-native']) mobile = 'React Native';
  else if (deps['@capacitor/core']) mobile = 'Capacitor';
  else if (deps['@ionic/react'] || deps['@ionic/angular'] || deps['@ionic/vue']) mobile = 'Ionic';

  let fw = FRAMEWORKS.find(([d]) => deps[d]);
  const devScript = scripts.dev ? 'dev' : scripts.start ? 'start' : scripts.serve ? 'serve' : null;

  let start = '';
  let port = 3000;
  let stack = fw ? fw[1] : 'Node.js';
  if (fw) port = fw[2];
  if (devScript) {
    const portArg = fw ? fw[3] : '';
    start = runScript(pm, devScript, portArg);
  } else {
    notes.push('No "dev" or "start" script found: ask a developer how to start it locally.');
  }
  if (fw && fw[0] === 'react-scripts') notes.push('Create React App reads the port from the PORT setting (handled automatically).');

  // Tests and coverage (the project's OWN tools)
  let testTool = null;
  if (deps.vitest) testTool = 'vitest';
  else if (deps.jest || (scripts.test && /jest/.test(scripts.test))) testTool = 'jest';
  else if (deps.mocha) testTool = 'mocha';
  else if (deps.karma) testTool = 'karma';
  else if (fw && fw[0] === 'react-scripts') testTool = 'jest (via react-scripts)';
  const hasTestScript = scripts.test && !/no test specified/.test(scripts.test);
  const testCommand = hasTestScript ? (pm === 'npm' ? 'npm test' : `${pm} test`) : testTool ? `npx ${testTool.split(' ')[0]}` : '';
  let coverageCommand = '';
  if (scripts.coverage) coverageCommand = runScript(pm, 'coverage');
  else if (scripts['test:coverage']) coverageCommand = runScript(pm, 'test:coverage');
  else if (testTool === 'vitest') coverageCommand = 'npx vitest run --coverage --coverage.reporter=json-summary --coverage.reporter=text-summary --coverage.reportsDirectory={out}';
  else if (testTool && testTool.startsWith('jest')) coverageCommand = `npx jest --coverage --coverageReporters=json-summary --coverageReporters=text-summary --coverageDirectory={out}`;
  if (testTool === 'vitest' && !deps['@vitest/coverage-v8'] && !deps['@vitest/coverage-istanbul']) {
    notes.push('Vitest coverage add-on is not installed in the project: coverage numbers may be unavailable (test results still work).');
  }
  if (deps['@playwright/test'] || deps.cypress) notes.push(`The project already has its own ${deps.cypress ? 'Cypress' : 'Playwright'} tests.`);

  // Phone apps can usually be built for Android and iPhone, some also for web.
  const type = mobile ? 'mixed' : 'web';
  if (mobile) stack = fw ? `${stack} + ${mobile}` : mobile;

  return {
    type,
    stack,
    package_manager: pm,
    install: installCommand(pm, dir),
    start,
    port,
    test_command: testCommand,
    coverage_command: coverageCommand,
    test_tool: testTool,
    mobile,
    notes,
  };
}

function findEnvExample(dir) {
  for (const f of ['.env.example', '.env.sample', '.env.template', '.env.local.example', '.env.development.example', 'example.env', '.env.dist']) {
    if (exists(dir, f)) return f;
  }
  return '';
}

function detect(dir) {
  const result = {
    type: 'web',
    stack: 'Unknown',
    install: '',
    start: '',
    port: 3000,
    test_command: '',
    coverage_command: '',
    env_example: findEnvExample(dir),
    notes: [],
    monorepo: false,
  };

  const pkg = readJsonSafe(path.join(dir, 'package.json'));
  if (pkg) {
    Object.assign(result, detectNode(dir, pkg));
    if (pkg.workspaces || exists(dir, 'pnpm-workspace.yaml') || exists(dir, 'turbo.json') || exists(dir, 'nx.json') || exists(dir, 'lerna.json')) {
      result.monorepo = true;
      result.notes.push('This is a monorepo (several apps in one repo): confirm which app to test.');
    }
  } else if (exists(dir, 'pubspec.yaml')) {
    Object.assign(result, { type: 'mixed', stack: 'Flutter', install: 'flutter pub get', start: '' });
    result.notes.push('Flutter app: phone testing needs a build from the developers (phase 2+).');
  } else if (exists(dir, 'manage.py')) {
    Object.assign(result, { stack: 'Django (Python)', install: 'pip install -r requirements.txt', start: 'python manage.py runserver {port}', port: 8000, test_command: 'python manage.py test' });
    result.notes.push('Python project: needs Python installed. Ask a developer if it uses a database.');
  } else if (exists(dir, 'Gemfile') && exists(dir, 'config', 'routes.rb')) {
    Object.assign(result, { stack: 'Ruby on Rails', install: 'bundle install', start: 'bin/rails server -p {port}', port: 3000, test_command: 'bin/rails test' });
    result.notes.push('Rails project: needs Ruby installed and usually a database. Ask a developer.');
  } else if (exists(dir, 'composer.json') && exists(dir, 'artisan')) {
    Object.assign(result, { stack: 'Laravel (PHP)', install: 'composer install', start: 'php artisan serve --port={port}', port: 8000, test_command: 'php artisan test' });
  } else if (exists(dir, 'index.html')) {
    Object.assign(result, { stack: 'Static website', install: '', start: 'npx --yes serve -l {port} .', port: 5000 });
  }

  // Native mobile projects
  const hasAndroid = exists(dir, 'android', 'build.gradle') || exists(dir, 'android', 'build.gradle.kts') || exists(dir, 'build.gradle') || exists(dir, 'app', 'build.gradle') || exists(dir, 'app', 'build.gradle.kts');
  const hasIos = exists(dir, 'ios') || fs.readdirSync(dir).some((f) => f.endsWith('.xcodeproj') || f.endsWith('.xcworkspace'));
  if (!pkg && hasAndroid && !hasIos) Object.assign(result, { type: 'android', stack: 'Native Android' });
  if (!pkg && hasIos && !hasAndroid) Object.assign(result, { type: 'ios', stack: 'Native iOS' });
  if (!pkg && hasIos && hasAndroid) Object.assign(result, { type: 'mixed', stack: 'Native Android + iOS' });
  result.has_android = hasAndroid;
  result.has_ios = hasIos;

  result.app_id = guessAppIds(dir);
  return result;
}

function guessAppIds(dir) {
  const ids = {};
  const appJson = readJsonSafe(path.join(dir, 'app.json'));
  if (appJson && appJson.expo) {
    if (appJson.expo.android && appJson.expo.android.package) ids.android = appJson.expo.android.package;
    if (appJson.expo.ios && appJson.expo.ios.bundleIdentifier) ids.ios = appJson.expo.ios.bundleIdentifier;
  }
  for (const g of ['android/app/build.gradle', 'android/app/build.gradle.kts', 'app/build.gradle', 'app/build.gradle.kts']) {
    try {
      const t = fs.readFileSync(path.join(dir, g), 'utf8');
      const m = t.match(/applicationId\s*=?\s*["']([\w.]+)["']/);
      if (m && !ids.android) ids.android = m[1];
    } catch {}
  }
  // Native iOS: PRODUCT_BUNDLE_IDENTIFIER in the Xcode project (first literal one,
  // skipping test targets and $(VARIABLES)).
  if (!ids.ios) {
    for (const base of ['ios', '.']) {
      let projects = [];
      try {
        projects = fs.readdirSync(path.join(dir, base)).filter((f) => f.endsWith('.xcodeproj'));
      } catch {}
      for (const proj of projects) {
        try {
          const t = fs.readFileSync(path.join(dir, base, proj, 'project.pbxproj'), 'utf8');
          const all = [...t.matchAll(/PRODUCT_BUNDLE_IDENTIFIER\s*=\s*"?([\w.-]+)"?;/g)].map((m) => m[1]);
          const id = all.find((x) => !/tests?$/i.test(x));
          if (id) {
            ids.ios = id;
            break;
          }
        } catch {}
      }
      if (ids.ios) break;
    }
  }
  return ids;
}

module.exports = { detect };
