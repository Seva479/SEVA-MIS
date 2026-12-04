/**
 * Phase 0 Security Specification Test Suite (Dirty Dozen Verifier)
 * Verifies static rule coverage against all 12 adversarial attack vectors in security_spec.md.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface SecurityTestCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  payload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  requiredRuleAssertion: RegExp;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read/write blocked by global default-deny & isVerifiedUser',
    targetPath: '/userPreferences/uid_1',
    operation: 'get',
    payload: {},
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/,
  },
  {
    id: 2,
    name: 'Cross-user preference theft blocked by owner check',
    targetPath: '/userPreferences/uid_1',
    operation: 'get',
    payload: {},
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /match\s+\/userPreferences\/\{userId\}[\s\S]*isOwner\(userId\)/,
  },
  {
    id: 3,
    name: 'Self-assigned admin escalation blocked on /admins',
    targetPath: '/admins/uid_2',
    operation: 'create',
    payload: { uid: 'uid_2', role: 'SUPER_ADMIN' },
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /match\s+\/admins\/\{userId\}[\s\S]*allow\s+create,\s*update,\s*delete:\s*if\s+false;/,
  },
  {
    id: 4,
    name: 'Unverified admin email spoof blocked by email_verified == true',
    targetPath: '/userPreferences/uid_1',
    operation: 'get',
    payload: {},
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /request\.auth\.token\.email_verified\s*==\s*true/,
  },
  {
    id: 5,
    name: 'Identity spoofing on create blocked by data.userId == request.auth.uid',
    targetPath: '/activityNotifications/notif_1',
    operation: 'create',
    payload: { userId: 'uid_other', title: 'Spoof', message: 'Test', status: 'unread' },
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /incoming\(\)\.userId\s*==\s*request\.auth\.uid/,
  },
  {
    id: 6,
    name: 'Shadow / ghost field injection blocked by hasOnly allowlist',
    targetPath: '/userPreferences/uid_1',
    operation: 'create',
    payload: {
      userId: 'uid_1',
      preferredLanguage: 'en',
      defaultProjectId: 'all',
      autoSyncOnWifi: true,
      isAdmin: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /data\.keys\(\)\.hasOnly\(/,
  },
  {
    id: 7,
    name: 'Document ID poisoning blocked by isValidId regex & size <= 128',
    targetPath: '/activityNotifications/../../bad$id',
    operation: 'create',
    payload: {},
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /function\s+isValidId\(id\)\s*\{\s*return\s+id\s+is\s+string\s*&&\s*id\.size\(\)\s*<=\s*128\s*&&\s*id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\);\s*\}/,
  },
  {
    id: 8,
    name: 'Oversized string payload blocked by strict .size() limits',
    targetPath: '/activityNotifications/notif_2',
    operation: 'create',
    payload: { title: 'x'.repeat(200), message: 'y'.repeat(5000) },
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /data\.message\.size\(\)\s*<=\s*500/,
  },
  {
    id: 9,
    name: 'Unbounded or invalid array blocked by size <= 5 & type check',
    targetPath: '/activityNotifications/notif_3',
    operation: 'create',
    payload: { tags: [123] },
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /data\.tags\.size\(\)\s*<=\s*5/,
  },
  {
    id: 10,
    name: 'Forged client timestamp blocked by request.time equality',
    targetPath: '/userPreferences/uid_1',
    operation: 'create',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /incoming\(\)\.createdAt\s*==\s*request\.time/,
  },
  {
    id: 11,
    name: 'Terminal state bypass blocked once status == archived',
    targetPath: '/activityNotifications/notif_4',
    operation: 'update',
    payload: { status: 'unread' },
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /existing\(\)\.status\s*!=\s*'archived'/,
  },
  {
    id: 12,
    name: 'Blanket list query scraping blocked by resource.data.userId check',
    targetPath: '/activityNotifications',
    operation: 'list',
    payload: {},
    expectedResult: 'PERMISSION_DENIED',
    requiredRuleAssertion: /allow\s+list:\s*if\s+isVerifiedUser\(\)\s*&&\s*\(resource\.data\.userId\s*==\s*request\.auth\.uid\s*\|\|\s*isBootstrappedAdmin\(\)\)/,
  },
];

export function verifyRulesAgainstDirtyDozen(rulesFile = 'firestore.rules'): {
  passed: number;
  failed: string[];
} {
  const fullPath = path.resolve(process.cwd(), rulesFile);
  const content = fs.readFileSync(fullPath, 'utf8');
  const failed: string[] = [];
  for (const tc of DIRTY_DOZEN_TESTS) {
    if (!tc.requiredRuleAssertion.test(content)) {
      failed.push(`#${tc.id} FAILED: ${tc.name}`);
    }
  }
  return { passed: DIRTY_DOZEN_TESTS.length - failed.length, failed };
}
