import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '..', 'src');

// Lightweight @/* resolver + TS transpile hook so Node runs src/*.ts directly without RN runtime
registerHooks({
  resolve(specifier, context, nextResolve) {
    // Route @/i18n directly to core.ts so formatters.ts skips React/expo-sqlite in language-context.tsx
    if (specifier === '@/i18n') {
      return {
        url: pathToFileURL(path.join(srcRoot, 'i18n', 'core.ts')).href,
        shortCircuit: true,
      };
    }

    let candidate;
    if (specifier.startsWith('@/')) {
      candidate = path.join(srcRoot, specifier.slice(2));
    } else if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      candidate = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (candidate && !path.extname(candidate)) {
      for (const ext of ['.ts', '.tsx', '.js']) {
        if (fs.existsSync(candidate + ext)) {
          return { url: pathToFileURL(candidate + ext).href, shortCircuit: true };
        }
      }
      const indexFile = path.join(candidate, 'index.ts');
      if (fs.existsSync(indexFile)) {
        return { url: pathToFileURL(indexFile).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('file:') && (url.endsWith('.ts') || url.endsWith('.tsx'))) {
      const source = fs.readFileSync(fileURLToPath(url), 'utf8');
      const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
        fileName: url,
      });
      return { format: 'module', source: outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { en } = await import('../src/i18n/en.ts');
const { ceb } = await import('../src/i18n/ceb.ts');
const { fil } = await import('../src/i18n/fil.ts');
const {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  getActiveLanguage,
  isLanguageCode,
  setActiveLanguage,
  t,
  translate,
} = await import('../src/i18n/core.ts');
const {
  formatBorrowerTag,
  formatDueStatus,
  formatInterestBadge,
  formatOverdueDays,
  formatReadableDate,
  formatShortDate,
} = await import('../src/utils/formatters.ts');

const dicts = { en, ceb, fil };
const languages = ['en', 'ceb', 'fil'];
const enKeys = Object.keys(en);

function extractPlaceholders(value) {
  const tokens = new Set();
  for (const match of value.matchAll(/\{(\w+)\}/g)) {
    tokens.add(match[1]);
  }
  return [...tokens].sort();
}

// 1. Exact key parity across en, ceb, fil (0 missing, 0 extra)
const enKeySet = new Set(enKeys);
for (const lang of ['ceb', 'fil']) {
  const langKeys = Object.keys(dicts[lang]);
  const langKeySet = new Set(langKeys);
  const missing = enKeys.filter((k) => !langKeySet.has(k));
  const extra = langKeys.filter((k) => !enKeySet.has(k));
  assert.deepEqual(missing, [], `${lang} is missing keys: ${missing.join(', ')}`);
  assert.deepEqual(extra, [], `${lang} has extra keys: ${extra.join(', ')}`);
}

// 2. Zero empty / whitespace-only values in all 3 dictionaries
for (const lang of languages) {
  for (const [key, value] of Object.entries(dicts[lang])) {
    assert.equal(typeof value, 'string', `${lang}[${key}] must be a string`);
    assert.ok(value.trim().length > 0, `${lang}[${key}] must not be empty or whitespace-only`);
  }
}

// 3. Exact {placeholder} token parity for every key across en, ceb, fil
for (const key of enKeys) {
  const expectedTokens = extractPlaceholders(en[key]);
  for (const lang of ['ceb', 'fil']) {
    const actualTokens = extractPlaceholders(dicts[lang][key]);
    assert.deepEqual(
      actualTokens,
      expectedTokens,
      `Placeholder mismatch for "${key}" in ${lang}: expected [${expectedTokens.join(', ')}], got [${actualTokens.join(', ')}]`,
    );
  }
}

// 4. Runtime engine checks
try {
  assert.equal(DEFAULT_LANGUAGE, 'en');
  assert.deepEqual(
    LANGUAGE_OPTIONS.map((opt) => opt.code),
    ['en', 'ceb', 'fil'],
  );

  assert.equal(isLanguageCode('en'), true);
  assert.equal(isLanguageCode('ceb'), true);
  assert.equal(isLanguageCode('fil'), true);
  for (const bad of ['tl', 'es', '', null, 123]) {
    assert.equal(isLanguageCode(bad), false, `isLanguageCode(${JSON.stringify(bad)}) should be false`);
  }

  assert.equal(
    translate('en', 'loanForm.recordedMessage', { amount: '₱1,000.00', name: 'Maria' }),
    '₱1,000.00 for Maria',
  );
  assert.equal(
    translate('en', 'loanForm.recordedMessage', { amount: '₱1,000.00' }),
    '₱1,000.00 for {name}',
  );
  assert.equal(
    translate('ceb', 'loanForm.recordedMessage', { amount: '₱500.00', name: 'Juan' }),
    '₱500.00 para kang Juan',
  );
  assert.equal(
    translate('fil', 'loanForm.recordedMessage', { amount: '₱500.00', name: 'Juan' }),
    '₱500.00 para kay Juan',
  );
  assert.equal(translate('en', 'format.overdueDays', { days: 0 }), '0d overdue');
  assert.equal(translate('en', 'loanForm.recordedMessage', {}), '{amount} for {name}');

  setActiveLanguage('ceb');
  assert.equal(getActiveLanguage(), 'ceb');
  assert.equal(t('common.noDueDate'), 'Walay Petsa');

  setActiveLanguage('fil');
  assert.equal(getActiveLanguage(), 'fil');
  assert.equal(t('common.noDueDate'), 'Walang Petsa');

  setActiveLanguage('en');
  assert.equal(getActiveLanguage(), 'en');
  assert.equal(t('common.noDueDate'), 'No due date');
} finally {
  setActiveLanguage('en');
}

// 5. Glossary guard checks
const forbiddenLocalWords = [
  'Mangungutang',
  'Tingbayad',
  'Balanse',
  'Aktibo',
  'Pinulongan',
  'Iskedyul',
  'Nabayran',
  'Opsyonal',
  'Nota',
  'Tala',
  'Wika',
  'Papason',
  'Papasa',
];
const forbiddenLocalRegex = new RegExp(`\\b(?:${forbiddenLocalWords.join('|')})\\b`, 'i');

for (const lang of ['ceb', 'fil']) {
  for (const [key, value] of Object.entries(dicts[lang])) {
    const match = value.match(forbiddenLocalRegex);
    assert.equal(
      match,
      null,
      `Forbidden glossary word "${match?.[0]}" found in ${lang}[${key}]: "${value}"`,
    );
  }
}

// Verify approved exceptions / exact stamps stay intact
assert.ok(
  ceb['loanForm.amountLabel'].includes('Pila ge Utang'),
  `ceb["loanForm.amountLabel"] must contain "Pila ge Utang", got "${ceb['loanForm.amountLabel']}"`,
);
assert.equal(ceb['borrowerCard.paidStampSub'], 'BAYAD NA');
assert.equal(fil['borrowerCard.paidStampSub'], 'BAYAD NA');
assert.equal(en['borrowerCard.paidStampSub'], 'FULLY SETTLED');
for (const lang of languages) {
  assert.equal(dicts[lang]['borrowerCard.paidStampTitle'], 'PAID', `${lang} paidStampTitle`);
  assert.equal(dicts[lang]['settings.languageSection'], 'LANGUAGE', `${lang} languageSection`);
}

const forbiddenEnglishLeaks = [
  'Kobra',
  'Puhunan',
  'Tubo',
  'Bag-ong',
  'Impas',
  'Walay',
  'Kinsa',
  'Gihulam',
  'Mangungutang',
  'Tingbayad',
  'na lang',
];
const forbiddenEnglishRegex = new RegExp(`\\b(?:${forbiddenEnglishLeaks.join('|')})\\b`, 'i');

for (const [key, value] of Object.entries(en)) {
  const scrubbed = value.replace(/\bPautangBai\b/gi, '');
  const match = scrubbed.match(forbiddenEnglishRegex);
  assert.equal(
    match,
    null,
    `Leaked Bisaya/Taglish word "${match?.[0]}" found in en[${key}]: "${value}"`,
  );
}

for (const lang of languages) {
  assert.equal(dicts[lang]['loanForm.dateCustomize'], 'Customize', `${lang} loanForm.dateCustomize`);
  assert.equal(
    dicts[lang]['paymentForm.dateCustomize'],
    'Customize',
    `${lang} paymentForm.dateCustomize`,
  );
  assert.equal(dicts[lang]['settings.languageTitle'], 'Language', `${lang} settings.languageTitle`);
}

// 6. Formatter checks across en, ceb, fil
const expectedTags = {
  en: {
    Silingan: 'Neighbor',
    Suki: 'Regular',
    Kaila: 'Friend',
    Pamilya: 'Family',
    Trabaho: 'Work',
    Classmate: 'Classmate',
  },
  ceb: {
    Silingan: 'Silingan',
    Suki: 'Suki',
    Kaila: 'Kaila',
    Pamilya: 'Pamilya',
    Trabaho: 'Trabaho',
    Classmate: 'Classmate',
  },
  fil: {
    Silingan: 'Kapitbahay',
    Suki: 'Suki',
    Kaila: 'Kakilala',
    Pamilya: 'Pamilya',
    Trabaho: 'Katrabaho',
    Classmate: 'Classmate',
  },
};

const expectedNoDueDate = {
  en: 'No due date',
  ceb: 'Walay Petsa',
  fil: 'Walang Petsa',
};

const expectedInterestBadges = {
  en: {
    none: '0% interest',
    fixed_amount: '+₱250.00 fee',
    percentage_monthly: '5% / mo',
    percentage_weekly: '2% / wk',
    percentage_daily: '1% / day',
    percentage_flat: '10% flat',
  },
  ceb: {
    none: 'Walay tubo',
    fixed_amount: '+₱250.00 tubo',
    percentage_monthly: '5% / bulan',
    percentage_weekly: '2% / semana',
    percentage_daily: '1% / adlaw',
    percentage_flat: '10% flat',
  },
  fil: {
    none: 'Walang tubo',
    fixed_amount: '+₱250.00 tubo',
    percentage_monthly: '5% / buwan',
    percentage_weekly: '2% / linggo',
    percentage_daily: '1% / araw',
    percentage_flat: '10% flat',
  },
};

const expectedOverdueDays = {
  en: { threeDays: '3d overdue', fallback: 'Overdue' },
  ceb: { threeDays: '3 ka adlaw lapas', fallback: 'Lapas Na' },
  fil: { threeDays: '3 araw lampas', fallback: 'Lampas Na' },
};

const expectedDueStatus = {
  en: {
    overdueShort: '3d overdue',
    overdueFullOne: '1 day overdue',
    overdueFullMany: '3 days overdue',
    dueToday: 'Due today',
    upcomingShort: 'Due in 5d',
    upcomingFullOne: 'Due in 1 day',
    upcomingFullMany: 'Due in 5 days',
    none: 'No due date',
  },
  ceb: {
    overdueShort: '3 ka adlaw lapas',
    overdueFullOne: '1 ka adlaw lapas',
    overdueFullMany: '3 ka adlaw lapas',
    dueToday: 'Bayad Karon',
    upcomingShort: '5 ka adlaw pa',
    upcomingFullOne: '1 ka adlaw pa',
    upcomingFullMany: '5 ka adlaw pa',
    none: 'Walay Petsa',
  },
  fil: {
    overdueShort: '3 araw lampas',
    overdueFullOne: '1 araw lampas',
    overdueFullMany: '3 araw lampas',
    dueToday: 'Bayad Ngayon',
    upcomingShort: '5 araw pa',
    upcomingFullOne: '1 araw pa',
    upcomingFullMany: '5 araw pa',
    none: 'Walang Petsa',
  },
};

const baseLoan = {
  id: 'l-1',
  borrower_id: 'b-1',
  principal_minor: 500000,
  currency: 'PHP',
  interest_type: 'none',
  fixed_charge_minor: 25000,
  interest_rate: null,
  interest_period: null,
  interest_start_date: '2026-12-01',
  loan_date: '2026-12-01',
  due_date: '2026-12-30',
  notes: null,
  status: 'active',
  server_version: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
};

try {
  for (const lang of languages) {
    setActiveLanguage(lang);

    // Borrower tags + unknown passthrough
    for (const [storedTag, expectedLabel] of Object.entries(expectedTags[lang])) {
      assert.equal(formatBorrowerTag(storedTag), expectedLabel, `${lang} tag ${storedTag}`);
    }
    assert.equal(formatBorrowerTag('VIP'), 'VIP', `${lang} unknown tag passthrough`);

    // Readable & short dates (including ISO timestamp and SQL datetime regressions)
    assert.equal(formatReadableDate(null), expectedNoDueDate[lang], `${lang} null due date`);
    assert.equal(formatReadableDate('2026-12-30T12:11:19.123Z'), 'Dec 30, 2026');
    assert.equal(formatReadableDate('2026-12-30 12:11:19'), 'Dec 30, 2026');
    assert.equal(
      formatShortDate('2026-12-30T12:11:19.123Z'),
      formatShortDate('2026-12-30'),
      `${lang} short date ISO parity`,
    );

    // Interest badges
    assert.equal(
      formatInterestBadge({ ...baseLoan, interest_type: 'none' }),
      expectedInterestBadges[lang].none,
    );
    assert.equal(
      formatInterestBadge({ ...baseLoan, interest_type: 'fixed_amount', fixed_charge_minor: 25000 }),
      expectedInterestBadges[lang].fixed_amount,
    );
    assert.equal(
      formatInterestBadge({ ...baseLoan, interest_type: 'percentage_monthly', interest_rate: '5' }),
      expectedInterestBadges[lang].percentage_monthly,
    );
    assert.equal(
      formatInterestBadge({ ...baseLoan, interest_type: 'percentage_weekly', interest_rate: '2' }),
      expectedInterestBadges[lang].percentage_weekly,
    );
    assert.equal(
      formatInterestBadge({ ...baseLoan, interest_type: 'percentage_daily', interest_rate: '1' }),
      expectedInterestBadges[lang].percentage_daily,
    );
    assert.equal(
      formatInterestBadge({ ...baseLoan, interest_type: 'percentage_flat', interest_rate: '10' }),
      expectedInterestBadges[lang].percentage_flat,
    );

    // Overdue days
    assert.equal(formatOverdueDays('2026-12-27', '2026-12-30'), expectedOverdueDays[lang].threeDays);
    assert.equal(formatOverdueDays('2026-12-30', '2026-12-30'), expectedOverdueDays[lang].fallback);
    assert.equal(formatOverdueDays(null, '2026-12-30'), expectedOverdueDays[lang].fallback);
    assert.equal(formatOverdueDays('not-a-date', '2026-12-30'), expectedOverdueDays[lang].fallback);

    // Due status
    const s = expectedDueStatus[lang];
    assert.deepEqual(formatDueStatus('2026-12-27', '2026-12-30', 'short'), {
      text: s.overdueShort,
      tone: 'overdue',
    });
    assert.deepEqual(formatDueStatus('2026-12-29', '2026-12-30', 'full'), {
      text: s.overdueFullOne,
      tone: 'overdue',
    });
    assert.deepEqual(formatDueStatus('2026-12-27', '2026-12-30', 'full'), {
      text: s.overdueFullMany,
      tone: 'overdue',
    });
    assert.deepEqual(formatDueStatus('2026-12-30', '2026-12-30'), {
      text: s.dueToday,
      tone: 'due_today',
    });
    assert.deepEqual(formatDueStatus('2027-01-04', '2026-12-30', 'short'), {
      text: s.upcomingShort,
      tone: 'upcoming',
    });
    assert.deepEqual(formatDueStatus('2026-12-31', '2026-12-30', 'full'), {
      text: s.upcomingFullOne,
      tone: 'upcoming',
    });
    assert.deepEqual(formatDueStatus('2027-01-04', '2026-12-30', 'full'), {
      text: s.upcomingFullMany,
      tone: 'upcoming',
    });
    assert.deepEqual(formatDueStatus(null, '2026-12-30'), {
      text: s.none,
      tone: 'none',
    });
    assert.deepEqual(formatDueStatus('not-a-date', '2026-12-30'), {
      text: 'not-a-date',
      tone: 'none',
    });
  }
} finally {
  setActiveLanguage('en');
}

console.log(
  `PASS: check-i18n.mjs all assertions succeeded (${enKeys.length} keys x ${languages.length} languages)`,
);
