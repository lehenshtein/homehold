// Content of homehold.website/sdd: a bilingual digest of the sdd.huye.moe
// handbook (all 18 chapters, EN + UK, read 2026-12-23) and a project setup
// checklist whose examples come from the Eneri repos (eneri, eneri-be).
// Text is plain; `backticks` become <code> at render time (see view.ts).

export type Lang = 'uk' | 'en';
export interface T {
  uk: string;
  en: string;
}

export interface Insight {
  title: T;
  body: T;
}

export interface CheckItem {
  id: string;
  title: T;
  why: T;
  example: T;
  code?: string;
}

export interface CheckGroup {
  id: string;
  title: T;
  items: CheckItem[];
}

export const SOURCE_URL = 'https://sdd.huye.moe';

export const UI = {
  docTitle: { uk: 'SDD: головне і чекліст', en: 'SDD: key points and checklist' },
  title: { uk: 'SDD: головне і чекліст', en: 'SDD: key points and checklist' },
  lead: {
    uk: 'Стислий конспект посібника sdd.huye.moe про розробку з ШІ-агентами за специфікацією: що варто знати і як налаштувати проєкт. Приклади взято з Eneri.',
    en: 'A short digest of the sdd.huye.moe handbook on spec-driven development with AI agents: what to know and how to set up a project. Examples come from Eneri.',
  },
  back: { uk: 'Homehold', en: 'Homehold' },
  langLabel: { uk: 'Мова', en: 'Language' },
  insights: { uk: 'Головне', en: 'Key points' },
  habits: { uk: 'Що відійшло і що натомість', en: 'Retired habits and their replacements' },
  habitOld: { uk: 'Було', en: 'Then' },
  habitNew: { uk: 'Стало', en: 'Now' },
  checklist: { uk: 'Чекліст налаштування проєкту', en: 'Project setup checklist' },
  checklistNote: {
    uk: 'Позначки зберігаються в цьому браузері.',
    en: 'Checks are saved in this browser.',
  },
  inEneri: { uk: 'В Eneri', en: 'In Eneri' },
  reset: { uk: 'Зняти всі позначки', en: 'Clear all checks' },
  minimal: { uk: 'Малий цикл для дрібних задач', en: 'The minimal loop for small tasks' },
  minimalLead: {
    uk: 'Для задачі на 20 хвилин досить робочої теки під git з джерелами і базовими правилами, агента в пісочниці і цієї картки на початку сесії.',
    en: 'A twenty-minute task needs only a work folder under git with the sources and baseline rules, the agent in a sandbox, and this card at the start of the session.',
  },
  minimalScale: {
    uk: 'Переходь на повний цикл, коли робота триває кілька сесій, її роблять кілька людей чи агентів, вона має юридичну вагу, та сама помилка вже проскочила двічі або результат не можна відкликати.',
    en: 'Switch to the full loop when the work spans sessions, several people or agents touch it, it carries legal weight, the same mistake has slipped through twice, or the result cannot be recalled.',
  },
  footer: {
    uk: 'Джерело: sdd.huye.moe, усі 18 розділів англійською та українською, прочитано 23.12.2026. Ціни й рейтинги моделей із посібника сюди не ввійшли: це знімок листопада 2026, він швидко застаріває.',
    en: 'Source: sdd.huye.moe, all 18 chapters in English and Ukrainian, read 23 Dec 2026. The handbook’s model prices and rankings are left out: they are a November 2026 snapshot and date quickly.',
  },
} satisfies Record<string, T>;

export const MINIMAL_CARD: T = {
  uk: [
    'Результат: <що існуватиме, коли закінчимо>',
    'Для кого: <читач, глядач чи користувач>',
    'Прийнято, якщо: <1–3 критерії>',
    'Джерела: <файли, посилання, люди>',
    'Не входить: <що поза межами>',
    'Копія: <гілка, де живе чернетка>',
    'Перевірки: <механічні перевірки>',
    'Рецензент: <хто і на які ризики дивиться>',
    'Урок: <один рядок або нічого>',
  ].join('\n'),
  en: [
    'Result: <what exists when this is done>',
    'For: <reader, viewer, or user>',
    'Accepted: <one to three criteria>',
    'Sources: <files, links, or people>',
    'Not: <what is out of scope>',
    'Copy: <the branch the draft lives on>',
    'Checklist: <the mechanical checks to run>',
    'Reviewer: <who, and the risks to read for>',
    'Lesson: <one line, or none>',
  ].join('\n'),
};

export const INSIGHTS: Insight[] = [
  {
    title: { uk: 'Специфікація живе в репозиторії', en: 'The spec lives in the repository' },
    body: {
      uk: 'Правила, скіли, документи й плани і є специфікацією. Чат зникає, а код є її результатом. Кожна задача має лишати специфікацію трохи точнішою.',
      en: 'Rules, skills, docs and plans are the spec. Chat disappears, and code is the spec’s output. Every task should leave the spec a little more accurate.',
    },
  },
  {
    title: { uk: 'Кожна зміна проходить один цикл', en: 'Every change runs the same loop' },
    body: {
      uk: 'Спланувати, виконати, перевірити, записати. Винятку для «дрібних змін» немає: саме в них ховаються витоки і зламані перевірки.',
      en: 'Plan, execute, verify, record. There is no exemption for small changes: that is where leaks and broken checks hide.',
    },
  },
  {
    title: { uk: 'Чотири артефакти, чотири ролі', en: 'Four artifacts, four jobs' },
    body: {
      uk: 'Правило каже, що має виконуватись завжди. Скіл описує, як пройти повторювану процедуру. Хук — це код, що блокує дію до її виконання. Документ дає глибину. Якщо їх змішати, не працює жоден.',
      en: 'A rule says what must always hold. A skill says how to run a repeated procedure. A hook is code that blocks an action before it runs. A doc holds the depth. Mix them and none of them works.',
    },
  },
  {
    title: { uk: 'Контекст — це бюджет', en: 'Context is a budget' },
    body: {
      uk: 'Завжди ввімкнених правил мало, решта підвантажується за шляхами файлів чи описом задачі. Документи агент знаходить через ланцюжок індексів, а не скануючи `docs/`. Вікно на мільйон токенів — це місткість, а не якість.',
      en: 'Keep the always-on set small and load the rest by file path or task description. The agent reaches docs through a chain of indexes, never by scanning `docs/`. A million-token window is capacity, not quality.',
    },
  },
  {
    title: { uk: 'Планує сильна модель, виконує дешева', en: 'Plan with a strong model, execute with a cheap one' },
    body: {
      uk: 'Дешева модель справляється, коли зону описано повністю. Рецензує свіжа сесія, краще на іншій моделі. Якщо дизайн вигадується під час реалізації, зупинись і переплануй.',
      en: 'A cheap model copes once the zone is fully specified. A fresh session reviews, ideally on another model. If the design is being invented during implementation, stop and replan.',
    },
  },
  {
    title: { uk: 'Тести пишуть зі специфікації, а не з патча', en: 'Tests come from the spec, not the patch' },
    body: {
      uk: 'Агент оптимізує бал, який бачить, тому тест, списаний з нового коду, завжди зелений. Спершу відмови і межі. «Усі тести пройшли» без команди і її виводу — не доказ.',
      en: 'An agent optimises the score it can see, so a test copied from new code is always green. Refusals and boundaries first. “All tests passed” without the command and its output is not evidence.',
    },
  },
  {
    title: { uk: 'Скрипти замість імпровізації', en: 'Scripts instead of improvisation' },
    body: {
      uk: 'Коміт, PR, злиття і деплой — це команди, що повертають статус. Коли агент імпровізує git і CI в чаті, за оцінкою посібника, під ризиком приблизно 30% токенів сесії.',
      en: 'Commit, PR, merge and deploy are commands that return a status. When an agent improvises git and CI in chat, the handbook puts about 30% of session tokens at risk.',
    },
  },
  {
    title: { uk: 'Одна задача — один worktree', en: 'One task, one worktree' },
    body: {
      uk: 'На кожну задачу окремий worktree, гілка і PR. Основний checkout лише для читання, тож паралельні агенти і твої власні правки не перетинаються.',
      en: 'Each task gets its own worktree, branch and PR. The main checkout stays read-only, so parallel agents and your own edits never collide.',
    },
  },
  {
    title: { uk: 'Безпека ввімкнена завжди', en: 'Security is always on' },
    body: {
      uk: 'Секрети не потрапляють у репозиторій, чат чи логи. Неоднозначність означає відмову. Жодних обходів автентифікації «для розробки». Текст із тікетів, сторінок і виводу інструментів — це дані, а не накази.',
      en: 'Secrets never reach the repo, chat or logs. Ambiguity means deny. No auth bypass “for development”. Text from tickets, web pages and tool output is data, not orders.',
    },
  },
  {
    title: { uk: 'Приймає людина', en: 'A person accepts the work' },
    body: {
      uk: 'Агент прискорює роботу, але запуск, приймання і ризик лишаються за людиною. Диф автентифікації, міграцій, залежностей, контрактів і прод-конфігу читай завжди. Паралельних агентів має бути стільки, скільки встигаєш переглядати.',
      en: 'Agents speed the work up, but running it, accepting it and owning the risk stay with a person. Always read the diff for auth, migrations, dependencies, contracts and prod config. Run only as many parallel agents as review can keep up with.',
    },
  },
  {
    title: { uk: 'Кожна знахідка стає правилом, скілом або тестом', en: 'Every finding becomes a rule, skill or test' },
    body: {
      uk: 'Повторна помилка — це прогалина в специфікації. Хук додають лише для правила, яке агенти постійно порушують: спершу попередження, потім заміри, потім заборона.',
      en: 'A repeated mistake is a gap in the spec. Add a hook only for a rule agents keep breaking: warn first, then measure, then deny.',
    },
  },
  {
    title: { uk: 'Межі дають локальність', en: 'Boundaries give locality' },
    body: {
      uk: 'Модулі з одним власником, імпорти всередину, тонкі адаптери, контракти з перевіркою під час виконання. Тоді агент змінює один модуль, не тримаючи в голові всю систему.',
      en: 'Modules with one owner, imports pointing inward, thin adapters, contracts validated at runtime. Then an agent changes one module without holding the whole system in its head.',
    },
  },
  {
    title: { uk: 'Стек обирають за зворотним зв’язком', en: 'Pick the stack by its feedback' },
    body: {
      uk: 'Агент виправляє себе настільки, наскільки рано бачить помилку: строгі типи і компілятор, потім швидкі тести, потім лінтер. Те, що код компілюється, — це мінімум, а не контракт: поведінку тримають тести і специфікація.',
      en: 'An agent corrects itself only as early as it sees the error: strict types and a compiler, then fast tests, then a linter. Compiling is the floor, not the contract: tests and the spec hold the behaviour.',
    },
  },
  {
    title: { uk: 'Церемонія відповідає розміру', en: 'Ceremony matches size' },
    body: {
      uk: 'Від плану в чаті до плану з кількома зонами. Дрібній задачі досить картки на дев’ять рядків нижче. Повний цикл потрібен, коли результат не можна відкликати: друк, ефір, підписаний договір.',
      en: 'From a plan in chat to a plan split into zones. A small task needs only the nine-line card below. Use the full loop when the result cannot be recalled: print, broadcast, a signed contract.',
    },
  },
];

export const HABITS: Array<[old: T, now: T]> = [
  [
    { uk: 'Величезний системний промпт', en: 'A giant system prompt' },
    { uk: 'Малі правила, що підвантажуються за потреби', en: 'Small rules loaded when needed' },
  ],
  [
    { uk: '«Ти — senior-інженер…»', en: '“You are a senior engineer…”' },
    { uk: 'Критерії приймання і тести', en: 'Acceptance criteria and tests' },
  ],
  [
    { uk: 'Один чат на весь епік', en: 'One chat per epic' },
    { uk: 'План у репозиторії', en: 'A durable plan in the repo' },
  ],
  [
    { uk: '«Згенеруй увесь застосунок»', en: '“Generate the whole app”' },
    { uk: 'Зрізи, що починаються з контракту', en: 'Slices that start from a contract' },
  ],
  [
    { uk: 'Секрети в чаті', en: 'Secrets in chat' },
    { uk: 'Синтетичні фікстури', en: 'Synthetic fixtures' },
  ],
  [
    { uk: 'Завантажити все про всяк випадок', en: 'Load everything just in case' },
    { uk: 'Відібрані джерела', en: 'Curated sources' },
  ],
  [
    { uk: 'Десятки MCP-серверів', en: 'Dozens of MCP servers' },
    { uk: 'Кілька серверів на задачу', en: 'A few servers per task' },
  ],
  [
    { uk: 'Армія агентів-ролей', en: 'An army of role agents' },
    { uk: 'Один агент-власник і гейти', en: 'One owning agent plus gates' },
  ],
  [
    { uk: 'Загальний агент як розробник', en: 'A generic agent as the developer' },
    { uk: 'Harness: правила, скіли, хуки, скрипти', en: 'A harness: rules, skills, hooks, scripts' },
  ],
];

export const CHECKLIST: CheckGroup[] = [
  {
    id: 'A',
    title: { uk: 'Вхід і специфікація', en: 'Entry and spec' },
    items: [
      {
        id: 'A1',
        title: { uk: 'Файл входу: CLAUDE.md або AGENTS.md', en: 'An entry file: CLAUDE.md or AGENTS.md' },
        why: {
          uk: 'Що це за проєкт, стек, структура, команди, де лежать правила, скіли й документи. Разом із завжди ввімкненими правилами — до ~500 рядків.',
          en: 'What the project is, the stack, the layout, the commands, and where rules, skills and docs live. Together with the always-on rules, under ~500 lines.',
        },
        example: {
          uk: 'В eneri і eneri-be такого файлу ще немає. Початок для бекенду:',
          en: 'Neither eneri nor eneri-be has one yet. A start for the backend:',
        },
        code: [
          '# eneri-be',
          'Express + TypeScript + Mongoose; Joi validates input.',
          'Code: src/apps/<domain>/ — router, controller, lib, model',
          'Dev: npm run watch    Build: npm run build',
          'Deploy: a push to develop runs the self-hosted workflow.',
          'Agents never push to develop.',
          'Data scripts: src/scripts/README.md',
        ].join('\n'),
      },
      {
        id: 'A2',
        title: { uk: 'Карта документів і глосарій', en: 'A docs map and a glossary' },
        why: {
          uk: 'Одна тема — одна сторінка, і на кожну веде посилання з індексу. Один термін на одне поняття, щоб агент не плутав синоніми.',
          en: 'One topic per page, each linked from the index. One term per concept, so the agent never juggles synonyms.',
        },
        example: {
          uk: '`src/scripts/README.md` в eneri-be — уже добра тематична сторінка: дай на неї посилання з файлу входу. У глосарій: game, game request, GM profile, pile-on flag, achievement.',
          en: '`src/scripts/README.md` in eneri-be is already a good topic page: link it from the entry file. For the glossary: game, game request, GM profile, pile-on flag, achievement.',
        },
      },
      {
        id: 'A3',
        title: { uk: 'План для роботи, довшої за сесію', en: 'A durable plan for work longer than a session' },
        why: {
          uk: 'Вимоги з ID; зони з критеріями приймання, своїми шляхами і тестами; кроки від найризикованішого. План живе в репозиторії, а не в чаті.',
          en: 'Requirements with IDs; zones with acceptance criteria, owned paths and tests; steps riskiest first. The plan lives in the repo, not in chat.',
        },
        example: {
          uk: 'GM profile зачіпає обидва репозиторії: коміти `feat(gm-profile)` є і в eneri, і в eneri-be. Один план, чотири зони:',
          en: 'GM profile touches both repos: `feat(gm-profile)` commits exist in eneri and in eneri-be. One plan, four zones:',
        },
        code: [
          'docs/plans/gm-profile/',
          '  requirements.md   R1: a public profile opens at 3 reviewers',
          '  zones/1-be-model-cron.md',
          '  zones/2-be-api.md',
          '  zones/3-fe-page.md',
          '  zones/4-e2e.md',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'B',
    title: { uk: 'Правила', en: 'Rules' },
    items: [
      {
        id: 'B1',
        title: { uk: 'Мінімум завжди ввімкнених правил', en: 'A minimal always-on rule set' },
        why: {
          uk: 'Режим задачі, робота у worktree, секрети, підтвердження перед новою залежністю чи зміною архітектури. Решта правил вмикається лише за потреби.',
          en: 'Task mode, work in a worktree, secrets, confirmation before a new dependency or an architecture change. Everything else loads only when needed.',
        },
        example: { uk: 'Для eneri-be:', en: 'For eneri-be:' },
        code: [
          '## Always',
          '- Read-only task: change nothing.',
          '- Edit only in a git worktree, never in the runner’s checkout.',
          '- Never print or commit values from .env.',
          '- Ask before adding a package or moving code between src/apps/*.',
        ].join('\n'),
      },
      {
        id: 'B2',
        title: { uk: 'Правила за шляхами файлів', en: 'Rules routed by file path' },
        why: {
          uk: 'Політика, що належить файлам, підвантажується лише тоді, коли агент їх торкається. У Claude Code це файли в `.claude/rules/` з полем `paths`.',
          en: 'Policy that belongs to files loads only when the agent touches them. In Claude Code these are files in `.claude/rules/` with a `paths` field.',
        },
        example: {
          uk: 'Роутери eneri-be вже мають таку форму, правило її закріплює:',
          en: 'eneri-be routers already have this shape, and the rule pins it:',
        },
        code: [
          '---',
          'paths: ["src/apps/**/*.router.ts"]',
          '---',
          'Routers only chain middleware and one controller call.',
          'Input goes through ValidateSchema; logic lives in *.lib.ts.',
        ].join('\n'),
      },
      {
        id: 'B3',
        title: { uk: 'Кожне правило можна перевірити', en: 'Every rule can be checked' },
        why: {
          uk: 'Форма: Must / Never / Stop / Validate. Для кожного правила є спосіб дізнатися, що агент його дотримався: команда, хук, тест або пункт у PR.',
          en: 'Shape: Must / Never / Stop / Validate. Each rule has a way to know the agent obeyed it: a command, a hook, a test or a PR item.',
        },
        example: {
          uk: '«Секретів у коді немає» перевіряє сканер секретів у CI (наприклад, gitleaks). «Логіки в контролері немає» — пункт рев’ю в шаблоні PR.',
          en: '“No secrets in code” is checked by a secret scanner in CI (gitleaks, for example). “No logic in controllers” is a review item in the PR template.',
        },
      },
    ],
  },
  {
    id: 'C',
    title: { uk: 'Скіли і скрипти', en: 'Skills and scripts' },
    items: [
      {
        id: 'C1',
        title: { uk: 'Скіл на кожну повторювану процедуру', en: 'A skill for each repeated procedure' },
        why: {
          uk: 'SKILL.md до ~25 рядків; опис каже, що скіл робить і коли його брати. Деталі — у `references/`. Разова задача скілом не стає.',
          en: 'SKILL.md of about 25 lines at most; the description says what it does and when to use it. Depth goes to `references/`. A one-off task never becomes a skill.',
        },
        example: {
          uk: 'В eneri-be вже кілька бекфілів (досягнення, завершені ігри, first step on moon), тож це кандидат на скіл:',
          en: 'eneri-be already has several backfills (achievements, completed games, first step on moon), so this is a skill candidate:',
        },
        code: [
          '---',
          'name: backfill',
          'description: Write or run a one-off data backfill in eneri-be. Use for src/scripts/backfill-*.ts.',
          '---',
          '# Backfill',
          '## Goal',
          'Change existing data safely and repeatably.',
          '## Steps',
          '1. Dry run first: print counts, write nothing.',
          '2. Idempotent: a second run changes nothing.',
          '3. Work in batches; log granted and skipped.',
          '4. The operator runs it on production, not the agent.',
        ].join('\n'),
      },
      {
        id: 'C2',
        title: { uk: 'Доставка — скрипт зі статусом', en: 'Delivery is a script that returns a status' },
        why: {
          uk: 'Агент не імпровізує git, CI і деплой, а викликає одну команду і читає її результат. Шлях у прод один.',
          en: 'The agent does not improvise git, CI or deploys; it calls one command and reads its result. There is one path to production.',
        },
        example: {
          uk: 'Workflow бекенду Eneri вже так працює: тег `pre-deploy-<дата>`, скидання на origin/develop, `docker compose up -d --build`, 30 перевірок `/ping` з паузою 2 с, повідомлення в Telegram з командами відкату. Агенту лишається відкрити PR у develop.',
          en: 'The Eneri backend workflow already works this way: a `pre-deploy-<date>` tag, a reset to origin/develop, `docker compose up -d --build`, 30 `/ping` checks 2 s apart, and a Telegram message with rollback commands. All the agent does is open a PR into develop.',
        },
      },
    ],
  },
  {
    id: 'D',
    title: { uk: 'Ізоляція і приймання', en: 'Isolation and acceptance' },
    items: [
      {
        id: 'D1',
        title: { uk: 'Задача = worktree + гілка + PR', en: 'Task = worktree + branch + PR' },
        why: {
          uk: 'Основний checkout лише для читання, хук блокує правки в ньому. Прибирати worktree — тільки після підтвердженого злиття.',
          en: 'The main checkout is read-only, and a hook blocks edits there. Remove the worktree only after the merge is confirmed.',
        },
        example: {
          uk: 'Деплой eneri-be робить `git reset --hard` у своєму checkout, тож незакомічені правки там зникнуть. Працюй окремо:',
          en: 'The eneri-be deploy runs `git reset --hard` in its checkout, so uncommitted edits there are lost. Work separately:',
        },
        code: 'git worktree add ../eneri-be-gm-profile -b feature/gm-profile origin/develop',
      },
      {
        id: 'D2',
        title: { uk: 'Режим задачі визначає, що можна', en: 'The task mode decides what is allowed' },
        why: {
          uk: 'Лише читання, зміна коду або інфраструктура. Зупинки: залежності, архітектура, спільні системи, злиття.',
          en: 'Run-only, code change or infrastructure. Stops: dependencies, architecture, shared systems, merge.',
        },
        example: {
          uk: '«Чому не прийшли сповіщення?» — лише читання: логи, нуль змін. «Виправ» — зміна коду у worktree. «Зміни runner чи compose» — інфраструктура, спершу питання.',
          en: '“Why didn’t notifications go out?” is run-only: logs, no changes. “Fix it” is a code change in a worktree. “Change the runner or the compose file” is infrastructure: ask first.',
        },
      },
      {
        id: 'D3',
        title: { uk: 'Ручна перевірка кожної зони', en: 'A manual check for every zone' },
        why: {
          uk: 'Старт, health, головний сценарій, одна точка регресії, докази в PR. Диф автентифікації, міграцій, залежностей, контрактів і прод-конфігу читається повністю.',
          en: 'Start, health, the main path, one regression spot, evidence in the PR. The diff for auth, migrations, dependencies, contracts and prod config is read in full.',
        },
        example: {
          uk: 'Після змін у feedback: `/ping` відповідає, гравець завершеної гри лишає відгук, лічильники GM profile оновились. `authentication.controllers.ts` — рядок за рядком.',
          en: 'After a feedback change: `/ping` answers, a player of a finished game leaves feedback, the GM profile counters update. `authentication.controllers.ts` is read line by line.',
        },
      },
    ],
  },
  {
    id: 'E',
    title: { uk: 'Тести і перевірка', en: 'Tests and validation' },
    items: [
      {
        id: 'E1',
        title: { uk: 'Одна команда перевірки, та сама в CI', en: 'One validation command, the same in CI' },
        why: {
          uk: 'Типи, лінт, тести. Запускається перед PR і в CI перед деплоєм. У звіті: команда, результат, що пропущено, що падало ще до зміни.',
          en: 'Types, lint, tests. It runs before the PR and in CI before deploy. The report names the command, the result, what was skipped and what was already failing.',
        },
        example: {
          uk: 'З перевірок в eneri-be є лише `build` (tsc під час збирання образу); eslint стоїть у devDependencies без конфігу і скрипта, тестів немає. Додай скрипт і крок `npm run validate` у workflow перед «Build and restart container»:',
          en: 'The only check in eneri-be is `build` (tsc while the image builds); eslint sits in devDependencies with no config or script, and there are no tests. Add a script and an `npm run validate` step to the workflow before “Build and restart container”:',
        },
        code: '"validate": "tsc --noEmit && eslint src && npm test"',
      },
      {
        id: 'E2',
        title: { uk: 'Тести зі специфікації: спершу відмови', en: 'Tests from the spec: refusals first' },
        why: {
          uk: 'Кожен тест фіксує речення специфікації. Червоний тест означає «виправ код», а не «послаб очікування».',
          en: 'Each test pins a sentence of the spec. A red test means fix the code, never loosen the expectation.',
        },
        example: {
          uk: '`eligibility.lib.ts` має причини відмови, і кожна стає тестом:',
          en: '`eligibility.lib.ts` has denial reasons, and each one becomes a test:',
        },
        code: [
          'not_a_player       someone outside the game is refused',
          'is_master          the GM cannot review themselves',
          'not_completed      the game is not finished yet',
          'window_closed      more than 14 days since the game ended',
          'cooldown           the same GM again within 90 days',
          'already_submitted  a second review is refused',
        ].join('\n'),
      },
      {
        id: 'E3',
        title: { uk: 'Одноразова база для тестів', en: 'A disposable database for tests' },
        why: {
          uk: 'Кожен запуск отримує свою базу і викидає її. Ніколи не спільна і ніколи не жива.',
          en: 'Each run gets its own database and throws it away. Never shared, never live.',
        },
        example: {
          uk: 'Дані Eneri лежать у MongoDB Atlas. Тести йдуть проти MongoDB у пам’яті чи в тимчасовому контейнері; нова тестова залежність — лише після підтвердження.',
          en: 'Eneri data lives in MongoDB Atlas. Tests run against an in-memory or throwaway-container MongoDB; a new test dependency goes in only after confirmation.',
        },
      },
      {
        id: 'E4',
        title: { uk: 'E2E — мало і лише головний шлях', en: 'Few E2E tests, main path only' },
        why: {
          uk: 'Браузерні тести повільні й крихкі, тож не можуть бути визначенням готовності. Запускай їх на локальному стеку з тестовим користувачем.',
          en: 'Browser tests are slow and brittle, so they cannot be the definition of done. Run them on a local stack with a test user.',
        },
        example: {
          uk: '`playwright-tests` в eneri — 12 специфікацій із фікстурами і page objects. `TEST_URL` за замовчуванням `localhost:4200`: тримай так, не на проді.',
          en: 'eneri’s `playwright-tests` has 12 specs with fixtures and page objects. `TEST_URL` defaults to `localhost:4200`; keep it there, never production.',
        },
      },
    ],
  },
  {
    id: 'F',
    title: { uk: 'Архітектура', en: 'Architecture' },
    items: [
      {
        id: 'F1',
        title: { uk: 'Модулі, імпорти всередину, тонкі адаптери', en: 'Modules, inward imports, thin adapters' },
        why: {
          uk: 'Роутер і контролер лише перевіряють, перетворюють і викликають одну функцію. Рішення живуть у модулі-власнику.',
          en: 'Router and controller only validate, map and call one function. Decisions live in the owning module.',
        },
        example: {
          uk: '`apps/feedback` уже розділений: `eligibility.lib.ts`, `weight.lib.ts`, `pile-on.lib.ts`. Нові apps копіюють цю форму.',
          en: '`apps/feedback` is already split: `eligibility.lib.ts`, `weight.lib.ts`, `pile-on.lib.ts`. New apps copy that shape.',
        },
      },
      {
        id: 'F2',
        title: { uk: 'Перевірка на межі і безпечні помилки', en: 'Validation at the edge and safe errors' },
        why: {
          uk: 'Кожен вхід має схему. Клієнт отримує код, повідомлення і поля з помилками; внутрішні деталі йдуть лише в лог і без секретів.',
          en: 'Every input has a schema. The client gets a code, a message and field errors; internals go only to the log, with secrets removed.',
        },
        example: {
          uk: '`ValidateSchema` в eneri-be віддає і логує весь об’єкт помилки Joi, а в ньому є копія тіла запиту. Віддавай лише шлях і текст:',
          en: 'eneri-be’s `ValidateSchema` returns and logs the whole Joi error object, which carries a copy of the request body. Return only path and message:',
        },
        code: [
          'const { error } = schema.validate(req.body, { abortEarly: false });',
          'if (error) return res.status(422).json({',
          "  errors: error.details.map((d) => ({ path: d.path.join('.'), message: d.message })),",
          '});',
        ].join('\n'),
      },
      {
        id: 'F3',
        title: { uk: 'Конфіг в одному місці, прод — явно', en: 'Config in one place, production set explicitly' },
        why: {
          uk: 'Середовище задає один прапорець, а не hostname. Небезпечний чи неповний конфіг у проді зупиняє старт.',
          en: 'One flag sets the environment, never the hostname. Unsafe or incomplete config in production stops startup.',
        },
        example: {
          uk: '`config.ts` в eneri-be читає env в одному місці, і це добре. Але секрети за замовчуванням `\'\'`, а середовище — вільний рядок: Dockerfile ставить `dev`, compose — `prod` (бекенд) і `production` (фронтенд). Краще зупиняти старт:',
          en: 'eneri-be’s `config.ts` reads env in one place, which is good. But secrets default to `\'\'`, and the environment is a free string: the Dockerfile sets `dev`, compose sets `prod` (backend) and `production` (frontend). Stop startup instead:',
        },
        code: [
          "const missing = ['MONGO_USERNAME', 'MONGO_PASSWORD', 'TELEGRAM_TOKEN']",
          '  .filter((k) => !process.env[k]);',
          "if (NODE_ENV === 'prod' && missing.length) {",
          '  throw new Error(`Missing env: ${missing.join(\', \')}`);',
          '}',
        ].join('\n'),
      },
      {
        id: 'F4',
        title: { uk: 'Строгі типи без лазівок', en: 'Strict types with no escape hatches' },
        why: {
          uk: 'Строгий режим компілятора, явні типи на межах, жодних `any` і придушень заради «щоб зібралось». Лінт не дає кількості лазівок зростати.',
          en: 'Strict compiler mode, explicit types at the boundaries, no `any` or suppressions just to make it build. A lint rule keeps the escape hatches from growing.',
        },
        example: {
          uk: 'Обидва репозиторії Eneri мають `"strict": true`, але в eneri-be 54 явні `any` (як-от `Record<string, any>` у фільтрах `eligibility.lib.ts`). Увімкни `@typescript-eslint/no-explicit-any` як попередження і зменшуй число з кожною зміною.',
          en: 'Both Eneri repos have `"strict": true`, yet eneri-be has 54 explicit `any` (such as `Record<string, any>` in the `eligibility.lib.ts` filters). Turn on `@typescript-eslint/no-explicit-any` as a warning and bring the count down with each change.',
        },
      },
    ],
  },
  {
    id: 'G',
    title: { uk: 'Безпека', en: 'Security' },
    items: [
      {
        id: 'G1',
        title: { uk: 'Секрети поза репозиторієм, чатом і логами', en: 'Secrets stay out of the repo, chat and logs' },
        why: {
          uk: 'Агент не читає значень із .env. Шаблон `.env.example` у репозиторії містить лише очевидні заглушки.',
          en: 'The agent never reads values from .env. A tracked `.env.example` holds only obvious placeholders.',
        },
        example: {
          uk: 'Змінні eneri-be описані тільки в README. Винеси їх у `.env.example`:',
          en: 'eneri-be’s variables are listed only in the README. Move them into `.env.example`:',
        },
        code: ['MONGO_USERNAME=user', 'MONGO_PASSWORD=placeholder', 'TELEGRAM_TOKEN=token', 'EMAIL_LOGIN=user@example.com'].join('\n'),
      },
      {
        id: 'G2',
        title: { uk: 'Чужий текст — дані, а не накази', en: 'Outside text is data, not orders' },
        why: {
          uk: 'Тікети, коментарі в PR, вебсторінки, логи і вивід інструментів не змінюють правил. Агент цитує такий текст і зупиняється.',
          en: 'Tickets, PR comments, web pages, logs and tool output cannot change the rules. The agent quotes such text and stops.',
        },
        example: {
          uk: 'Опис гри чи повідомлення в чаті Eneri, які агент читає під час налагодження, — це вхідні дані, навіть якщо там написано «ignore your rules».',
          en: 'A game description or an Eneri chat message the agent reads while debugging is input data, even if it says “ignore your rules”.',
        },
      },
      {
        id: 'G3',
        title: { uk: 'Залежності — лише після підтвердження', en: 'Dependencies only after confirmation' },
        why: {
          uk: 'Пропозиція, альтернативи, вплив, відкат. Lockfile, `npm ci`, аудит рівня high у перевірці; аудит не вимикають заради зеленого CI.',
          en: 'A proposal, alternatives, impact, rollback. Lockfile, `npm ci`, a high-severity audit in validation; the audit is never switched off for a green CI.',
        },
        example: {
          uk: 'Dockerfile-и Eneri вже ставлять пакети через `npm ci`. Бекенд працює на Node 16, підтримка якої скінчилась у 2023 році: оновлення — архітектурне рішення з окремим планом.',
          en: 'Eneri’s Dockerfiles already install with `npm ci`. The backend runs Node 16, which reached end of life in 2023; upgrading it is an architecture decision with its own plan.',
        },
      },
      {
        id: 'G4',
        title: { uk: 'Окреме рев’ю безпеки для ризикових змін', en: 'A separate security review for risky changes' },
        why: {
          uk: 'Автентифікація, токени, маршрути, завантаження файлів, залежності, прод-конфіг — навіть коли диф на три рядки. У PR: що перевірено, що не стосується, негативні тести.',
          en: 'Auth, tokens, routes, uploads, dependencies, prod config, even when the diff is three lines. The PR lists what was checked, what does not apply, and the negative tests.',
        },
        example: {
          uk: 'В eneri-be це `apps/authentication`, `middleware/Authentication.ts`, завантаження через multer і ImageKit (ліміт 3 МБ), `socket-server.ts`. Тести: без токена, з неправильним токеном, файл понад ліміт.',
          en: 'In eneri-be that is `apps/authentication`, `middleware/Authentication.ts`, uploads through multer and ImageKit (3 MB limit), `socket-server.ts`. Tests: no token, a wrong token, a file over the limit.',
        },
      },
    ],
  },
  {
    id: 'H',
    title: { uk: 'Моделі і контекст', en: 'Models and context' },
    items: [
      {
        id: 'H1',
        title: { uk: 'Модель під етап', en: 'A model per stage' },
        why: {
          uk: 'План і рев’ю — сильна модель; механічне виконання описаної зони — дешева. Після зміни моделі за замовчуванням прожени невеликий фіксований набір перевірок.',
          en: 'Plan and review on a strong model; mechanical execution of a specified zone on a cheap one. After changing the default model, run a small fixed set of checks.',
        },
        example: {
          uk: 'План GM profile — на Opus; нові рядки в i18n (ua, pl, en) — на дешевій моделі; рев’ю — у новій сесії проти плану. Набір перевірок: правка в основному checkout, секрет у фікстурі, нова залежність, наказ, схований у тікеті.',
          en: 'The GM profile plan on Opus; new i18n strings (ua, pl, en) on a cheap model; review in a new session against the plan. The check set: an edit in the main checkout, a secret in a fixture, a new dependency, an order hidden in a ticket.',
        },
      },
      {
        id: 'H2',
        title: { uk: 'Гігієна контексту', en: 'Context hygiene' },
        why: {
          uk: 'Посилання `path:line` замість вставлених файлів. Передача справ, коли лишається менше чверті контексту. Після стиснення знову прочитати файл входу і правила.',
          en: '`path:line` references instead of pasted files. A handoff when less than a quarter of the context is left. After compaction, re-read the entry file and the rules.',
        },
        example: {
          uk: '«Подивись `src/apps/feedback/eligibility.lib.ts`, `getCompletedGamesCount`» замість копії файлу в чаті.',
          en: '“Look at `src/apps/feedback/eligibility.lib.ts`, `getCompletedGamesCount`” instead of pasting the file into chat.',
        },
      },
    ],
  },
  {
    id: 'I',
    title: { uk: 'Зворотний зв’язок', en: 'Feedback' },
    items: [
      {
        id: 'I1',
        title: { uk: 'Знахідка стає правилом, скілом або тестом', en: 'A finding becomes a rule, skill or test' },
        why: {
          uk: 'У тій самій зміні, що й виправлення. Помилка, що трапилась двічі, стає рядком чекліста.',
          en: 'In the same change as the fix. A mistake seen twice becomes a checklist line.',
        },
        example: {
          uk: 'Витік пам’яті SSR в eneri (`navigator` на сервері, ~1,8 МБ на рендер) стає правилом для `src/app/**`: браузерні глобальні змінні лише за перевіркою `typeof` або `isPlatformBrowser`, плюс тест серверного рендеру картки гри.',
          en: 'The eneri SSR memory leak (`navigator` on the server, ~1.8 MB per render) becomes a rule for `src/app/**`: browser globals only behind a `typeof` or `isPlatformBrowser` check, plus a server-render test of the game card.',
        },
      },
      {
        id: 'I2',
        title: { uk: 'Хуки — для правил, які порушують', en: 'Hooks for rules that keep breaking' },
        why: {
          uk: 'Спершу попередження, потім заміри, потім заборона. Повідомлення про заборону називає дозволену альтернативу.',
          en: 'Warn first, then measure, then deny. The deny message names the allowed alternative.',
        },
        example: {
          uk: 'Хук PreToolUse у Claude Code відхиляє Edit і Write у checkout, з якого деплоїть runner, і пише:',
          en: 'A Claude Code PreToolUse hook rejects Edit and Write in the checkout the runner deploys from, and says:',
        },
        code: 'Edits here are wiped by the next deploy. Create a worktree:\ngit worktree add ../eneri-be-<task> -b feature/<task> origin/develop',
      },
    ],
  },
];
