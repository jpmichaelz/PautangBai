import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '..', 'src');

// Lightweight @/* resolver + TS transpile hook so Node runs src/*.ts directly
registerHooks({
  resolve(specifier, context, nextResolve) {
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

const {
  planLoanNotifications,
  DEFAULT_NOTIFICATION_PREFS,
  MAX_OS_SCHEDULED_NOTIFICATIONS,
  CHANNEL_UPCOMING,
  CHANNEL_OVERDUE,
  NOTIFICATION_GROUP_KEY,
} = await import('../src/services/notifications/notificationPlanner.ts');

const now = new Date(2026, 11, 30, 8, 0, 0, 0); // Dec 30, 2026 08:00 local

const baseBorrower = {
  id: 'b-1',
  name: 'Maria Santos',
  phone: null,
  email: null,
  address: null,
  notes: null,
  status: 'active',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
};

const baseLoan = {
  id: 'l-1',
  borrower_id: 'b-1',
  principal_minor: 500000,
  currency: 'PHP',
  interest_type: 'fixed_amount',
  fixed_charge_minor: 25000,
  interest_rate: null,
  interest_period: null,
  interest_start_date: '2026-12-15',
  loan_date: '2026-12-15',
  due_date: '2027-01-05',
  notes: null,
  status: 'active',
  server_version: null,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z',
  deleted_at: null,
};

// 1. Active upcoming loan produces 6 milestones (3 upcoming + 3 overdue) in shared Android group
const fullPlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [baseLoan],
  payments: [],
  prefs: DEFAULT_NOTIFICATION_PREFS,
  now,
});
assert.equal(fullPlan.length, 6);
assert.deepEqual(
  fullPlan.map((n) => n.type),
  ['upcoming_3d', 'upcoming_1d', 'due_today', 'overdue_1d', 'overdue_3d', 'overdue_7d'],
);
assert.equal(fullPlan[0].channelId, CHANNEL_UPCOMING);
assert.equal(fullPlan[3].channelId, CHANNEL_OVERDUE);
assert.ok(fullPlan.every((n) => n.groupKey === NOTIFICATION_GROUP_KEY));
assert.ok(fullPlan.every((n) => n.title === 'Maria Santos'));
assert.equal(fullPlan[0].body, 'Due in 3 days · ₱5,250.00');
assert.equal(fullPlan[1].body, 'Due tomorrow · ₱5,250.00');
assert.equal(fullPlan[2].body, 'Due today · ₱5,250.00');
assert.equal(fullPlan[3].body, 'Overdue by 1 day · ₱5,250.00');
assert.equal(fullPlan[4].body, 'Overdue by 3 days · ₱5,250.00');
assert.equal(fullPlan[5].body, 'Overdue by 7 days · ₱5,250.00');

// 2. Partial payment updates remaining balance and contentHash
const partialPlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [baseLoan],
  payments: [
    {
      id: 'p-1',
      loan_id: 'l-1',
      amount_minor: 200000,
      payment_date: '2026-12-28',
      payment_method: 'cash',
      reference: null,
      notes: null,
      allocation_json: null,
      sync_status: 'pending',
      created_at: '2026-12-28T00:00:00Z',
      updated_at: '2026-12-28T00:00:00Z',
      deleted_at: null,
    },
  ],
  prefs: DEFAULT_NOTIFICATION_PREFS,
  now,
});
assert.equal(partialPlan.length, 6);
assert.ok(partialPlan[0].body.includes('3,250.00'));
assert.notEqual(partialPlan[0].contentHash, fullPlan[0].contentHash);

// 3. Full payment cancels all reminders even if loan.status still says 'overdue'
const paidPlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [{ ...baseLoan, status: 'overdue' }],
  payments: [
    {
      id: 'p-2',
      loan_id: 'l-1',
      amount_minor: 525000,
      payment_date: '2026-12-29',
      payment_method: 'cash',
      reference: null,
      notes: null,
      allocation_json: null,
      sync_status: 'pending',
      created_at: '2026-12-29T00:00:00Z',
      updated_at: '2026-12-29T00:00:00Z',
      deleted_at: null,
    },
  ],
  prefs: DEFAULT_NOTIFICATION_PREFS,
  now,
});
assert.equal(paidPlan.length, 0);

// 4. Soft-deleted borrower excludes active child loans
const deletedBorrowerPlan = planLoanNotifications({
  borrowers: [{ ...baseBorrower, deleted_at: '2026-12-29T00:00:00Z' }],
  loans: [baseLoan],
  payments: [],
  prefs: DEFAULT_NOTIFICATION_PREFS,
  now,
});
assert.equal(deletedBorrowerPlan.length, 0);

// 5. Already-overdue loan past +7d schedules single deterministic overdue_followup at next slot (today 09:00)
const deepOverduePlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [{ ...baseLoan, due_date: '2026-12-20' }],
  payments: [],
  prefs: DEFAULT_NOTIFICATION_PREFS,
  now,
});
assert.equal(deepOverduePlan.length, 1);
assert.equal(deepOverduePlan[0].type, 'overdue_followup');
assert.equal(deepOverduePlan[0].scheduledFor.getDate(), 30);
assert.equal(deepOverduePlan[0].scheduledFor.getHours(), 9);
assert.equal(deepOverduePlan[0].title, 'Maria Santos');
assert.equal(deepOverduePlan[0].body, 'Overdue by 10 days · ₱5,250.00');

// 6. Global 50-notification cap enforced in chronological order
const manyLoans = Array.from({ length: 15 }, (_, i) => ({
  ...baseLoan,
  id: `l-${i}`,
  due_date: `2027-01-${String(5 + i).padStart(2, '0')}`,
}));
const cappedPlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: manyLoans,
  payments: [],
  prefs: DEFAULT_NOTIFICATION_PREFS,
  now,
});
assert.equal(cappedPlan.length, MAX_OS_SCHEDULED_NOTIFICATIONS);
for (let i = 1; i < cappedPlan.length; i++) {
  assert.ok(
    cappedPlan[i].scheduledFor.getTime() >= cappedPlan[i - 1].scheduledFor.getTime(),
  );
}

// 7. Disabled preference yields 0 reminders
const disabledPlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [baseLoan],
  payments: [],
  prefs: { ...DEFAULT_NOTIFICATION_PREFS, enabled: false },
  now,
});
assert.equal(disabledPlan.length, 0);

// 8. Borrower rename & reminder hour change invalidate contentHash
const renamedPlan = planLoanNotifications({
  borrowers: [{ ...baseBorrower, name: 'Maria C. Santos' }],
  loans: [baseLoan],
  payments: [],
  prefs: DEFAULT_NOTIFICATION_PREFS,
  now,
});
assert.equal(renamedPlan[0].title, 'Maria C. Santos');
assert.notEqual(renamedPlan[0].contentHash, fullPlan[0].contentHash);

const rehourPlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [baseLoan],
  payments: [],
  prefs: { ...DEFAULT_NOTIFICATION_PREFS, hour: 18 },
  now,
});
assert.equal(rehourPlan[0].scheduledFor.getHours(), 18);
assert.notEqual(rehourPlan[0].contentHash, fullPlan[0].contentHash);

// 9. Category toggles (upcoming-only, overdue-only, both-off)
const upcomingOnly = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [baseLoan],
  payments: [],
  prefs: { ...DEFAULT_NOTIFICATION_PREFS, notifyUpcoming: true, notifyOverdue: false },
  now,
});
assert.deepEqual(upcomingOnly.map((n) => n.type), ['upcoming_3d', 'upcoming_1d', 'due_today']);

const overdueOnly = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [baseLoan],
  payments: [],
  prefs: { ...DEFAULT_NOTIFICATION_PREFS, notifyUpcoming: false, notifyOverdue: true },
  now,
});
assert.deepEqual(overdueOnly.map((n) => n.type), ['overdue_1d', 'overdue_3d', 'overdue_7d']);

const bothOff = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [baseLoan],
  payments: [],
  prefs: { ...DEFAULT_NOTIFICATION_PREFS, notifyUpcoming: false, notifyOverdue: false },
  now,
});
assert.equal(bothOff.length, 0);

// 10. Archived borrower, invalid/missing due_date, deleted/cancelled loans excluded; deleted payment ignored
assert.equal(
  planLoanNotifications({
    borrowers: [{ ...baseBorrower, status: 'archived' }],
    loans: [baseLoan],
    payments: [],
    prefs: DEFAULT_NOTIFICATION_PREFS,
    now,
  }).length,
  0,
);
assert.equal(
  planLoanNotifications({
    borrowers: [baseBorrower],
    loans: [
      { ...baseLoan, id: 'l-null', due_date: null },
      { ...baseLoan, id: 'l-bad', due_date: '2027-02-30' },
      { ...baseLoan, id: 'l-del', deleted_at: '2026-12-29T00:00:00Z' },
      { ...baseLoan, id: 'l-can', status: 'cancelled' },
    ],
    payments: [],
    prefs: DEFAULT_NOTIFICATION_PREFS,
    now,
  }).length,
  0,
);
const deletedPaymentPlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [baseLoan],
  payments: [
    {
      id: 'p-del',
      loan_id: 'l-1',
      amount_minor: 525000,
      payment_date: '2026-12-29',
      payment_method: 'cash',
      reference: null,
      notes: null,
      allocation_json: null,
      sync_status: 'pending',
      created_at: '2026-12-29T00:00:00Z',
      updated_at: '2026-12-29T00:00:00Z',
      deleted_at: '2026-12-29T01:00:00Z',
    },
  ],
  prefs: DEFAULT_NOTIFICATION_PREFS,
  now,
});
assert.equal(deletedPaymentPlan.length, 6);
assert.equal(deletedPaymentPlan[0].body, 'Due in 3 days · ₱5,250.00');

// 11. Deep overdue past today's slot rolls to tomorrow; mid-overdue schedules remaining fixed milestones only; invalid hour falls back to 9
const afternoonNow = new Date(2026, 11, 30, 10, 0, 0, 0);
const rolloverPlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [{ ...baseLoan, due_date: '2026-12-20' }],
  payments: [],
  prefs: { ...DEFAULT_NOTIFICATION_PREFS, hour: 9 },
  now: afternoonNow,
});
assert.equal(rolloverPlan.length, 1);
assert.equal(rolloverPlan[0].type, 'overdue_followup');
assert.equal(rolloverPlan[0].scheduledFor.getDate(), 31);
assert.equal(rolloverPlan[0].body, 'Overdue by 11 days · ₱5,250.00');

const midOverduePlan = planLoanNotifications({
  borrowers: [baseBorrower],
  loans: [{ ...baseLoan, due_date: '2026-12-28' }],
  payments: [],
  prefs: { ...DEFAULT_NOTIFICATION_PREFS, hour: 99 },
  now,
});
assert.deepEqual(midOverduePlan.map((n) => n.type), ['overdue_3d', 'overdue_7d']);
assert.equal(midOverduePlan[0].scheduledFor.getHours(), 9);

console.log('PASS: all 11 offline notification planner assertions succeeded.');
