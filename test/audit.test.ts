import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

describe('AuditLog persistence', () => {
  it('retains ordered events and detector results when reopening the JSONL log', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cerberus-audit-'));
    try {
      const logPath = path.join(directory, 'audit.jsonl');
      const log = new AuditLog(logPath);
      expect(log.readAll()).toEqual([]);
      const entries: AuditEvent[] = [
        { timestamp: 100, action: 'test', payment: { to: 'fixture', amount: 1 }, decision: 'allowed', reason: 'ok' },
        { timestamp: 101, action: 'test', payment: { to: 'fixture', amount: 9 }, decision: 'blocked', reason: 'policy\nviolation',
          detector_results: { fixture: { flagged: true, confidence: 1, reason: 'test' } } },
      ];
      entries.forEach(event => log.log(event));
      const reopened = new AuditLog(logPath);
      expect(reopened.readAll()).toEqual(entries);
      expect(reopened.report()).toEqual({
        total: 2, allowed: 1, blocked: 1, requires_approval: 0,
        flagged: 1, totalAmount: 1, blockedReasons: ['policy\nviolation'],
      });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});


describe('AuditLog report at the epoch', () => {
  it('honors an explicit zero cutoff without treating it as absent', () => {
    const audit = new AuditLog('unused.jsonl');
    audit.readAll = () => [
      { timestamp: -1, action: 'test', payment: { to: 'fixture', amount: 8 }, decision: 'allowed', reason: 'before' },
      { timestamp: 0, action: 'test', payment: { to: 'fixture', amount: 2 }, decision: 'allowed', reason: 'epoch' },
      { timestamp: 1, action: 'test', payment: { to: 'fixture', amount: 3 }, decision: 'allowed', reason: 'after' },
    ];
    expect(audit.report().totalAmount).toBe(13);
    expect(audit.report({ since: 0 }).totalAmount).toBe(5);
    expect(audit.report({ since: 0 }).total).toBe(2);
  });
});
