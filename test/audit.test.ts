import { describe, it, expect } from 'vitest';
import { AuditLog, type AuditEvent } from '../src/audit.js';

describe('AuditLog report', () => {
  it('counts only events in the requested window and sums allowed amounts', () => {
    const events: AuditEvent[] = [
      { timestamp: 99, action: 'test', payment: { to: 'fixture', amount: 100 }, decision: 'allowed', reason: 'old' },
      { timestamp: 100, action: 'test', payment: { to: 'fixture', amount: 3 }, decision: 'allowed', reason: 'ok' },
      { timestamp: 101, action: 'test', payment: { to: 'fixture', amount: 20 }, decision: 'blocked', reason: 'policy', detector_results: { fixture: { flagged: true, confidence: 1, reason: 'test' } } },
      { timestamp: 102, action: 'test', payment: { to: 'fixture', amount: 7 }, decision: 'requires_approval', reason: 'hold' },
      { timestamp: 103, action: 'test', payment: { to: 'fixture', amount: 2 }, decision: 'allowed', reason: 'ok' },
    ];
    const audit = new AuditLog('unused.jsonl');
    audit.readAll = () => events;
    expect(audit.report({ since: 100 })).toEqual({
      total: 4,
      allowed: 2,
      blocked: 1,
      requires_approval: 1,
      flagged: 1,
      totalAmount: 5,
      blockedReasons: ['policy'],
    });
  });
});
