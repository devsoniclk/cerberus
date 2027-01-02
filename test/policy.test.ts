import { describe, it, expect } from 'vitest';
import { PolicyEngine } from '../src/policy.js';

describe('PolicyEngine', () => {
  it('uses default policy when no input given', () => {
    const engine = new PolicyEngine();
    const config = engine.getConfig();
    expect(config.defaults.max_per_payment_usd).toBe(5);
    expect(config.defaults.on_violation).toBe('block');
  });

  it('blocks denied recipients', () => {
    const engine = new PolicyEngine({
      defaults: { on_violation: 'block', max_per_payment_usd: 5, max_per_day_usd: 50, max_per_hour_usd: 20 },
      recipients: { allow: [], deny: ['0xbad'], first_seen_hold: false },
      detectors: { prompt_injection: false, intent_mismatch: false, drain_pattern: false },
      kill_switch: { freeze_on_violation: false },
      approval: { threshold_usd: 10 },
    });
    const result = engine.evaluate({ to: '0xbad', amount: 1 });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('deny list');
  });

  it('allows recipients on allow list', () => {
    const engine = new PolicyEngine({
      defaults: { on_violation: 'block', max_per_payment_usd: 5, max_per_day_usd: 50, max_per_hour_usd: 20 },
      recipients: { allow: ['0xgood'], deny: [], first_seen_hold: true },
      detectors: { prompt_injection: false, intent_mismatch: false, drain_pattern: false },
      kill_switch: { freeze_on_violation: false },
      approval: { threshold_usd: 10 },
    });
    const result = engine.evaluate({ to: '0xgood', amount: 3 });
    expect(result.allowed).toBe(true);
    expect(result.requires_approval).toBe(false);
  });

  it('holds new recipients when first_seen_hold is true', () => {
    const engine = new PolicyEngine({
      defaults: { on_violation: 'block', max_per_payment_usd: 5, max_per_day_usd: 50, max_per_hour_usd: 20 },
      recipients: { allow: [], deny: [], first_seen_hold: true },
      detectors: { prompt_injection: false, intent_mismatch: false, drain_pattern: false },
      kill_switch: { freeze_on_violation: false },
      approval: { threshold_usd: 10 },
    });
    const result = engine.evaluate({ to: '0xnewaddr', amount: 1 });
    expect(result.requires_approval).toBe(true);
  });

  it('blocks payments exceeding per-payment cap', () => {
    const engine = new PolicyEngine({
      defaults: { on_violation: 'block', max_per_payment_usd: 5, max_per_day_usd: 50, max_per_hour_usd: 20 },
      recipients: { allow: [], deny: [], first_seen_hold: false },
      detectors: { prompt_injection: false, intent_mismatch: false, drain_pattern: false },
      kill_switch: { freeze_on_violation: false },
      approval: { threshold_usd: 100 },
    });
    const result = engine.evaluate({ to: '0xanyone', amount: 50 });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('per-payment cap');
  });

  it('requires approval above threshold', () => {
    const engine = new PolicyEngine({
      defaults: { on_violation: 'block', max_per_payment_usd: 100, max_per_day_usd: 1000, max_per_hour_usd: 500 },
      recipients: { allow: [], deny: [], first_seen_hold: false },
      detectors: { prompt_injection: false, intent_mismatch: false, drain_pattern: false },
      kill_switch: { freeze_on_violation: false },
      approval: { threshold_usd: 10 },
    });
    const result = engine.evaluate({ to: '0xanyone', amount: 15 });
    expect(result.requires_approval).toBe(true);
  });

  it('blocks hourly cap exceeded', () => {
    const engine = new PolicyEngine({
      defaults: { on_violation: 'block', max_per_payment_usd: 50, max_per_day_usd: 500, max_per_hour_usd: 10 },
      recipients: { allow: [], deny: [], first_seen_hold: false },
      detectors: { prompt_injection: false, intent_mismatch: false, drain_pattern: false },
      kill_switch: { freeze_on_violation: false },
      approval: { threshold_usd: 100 },
    });
    const now = Date.now();
    const recent = [
      { to: '0xa', amount: 5, timestamp: now - 1000 },
      { to: '0xb', amount: 4, timestamp: now - 2000 },
    ];
    const result = engine.evaluate({ to: '0xc', amount: 3 }, { recentPayments: recent });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Hourly spend');
  });

  it('blocks an over-cap payment to a new recipient instead of asking for approval', () => {
    const engine = new PolicyEngine();
    const result = engine.evaluate({ to: '0xbrandnew', amount: 100 });
    expect(result.allowed).toBe(false);
    expect(result.requires_approval).toBe(false);
    expect(result.reason).toContain('per-payment cap');
  });

  it('blocks a new recipient over the hourly cap instead of asking for approval', () => {
    const engine = new PolicyEngine();
    const now = Date.now();
    const recent = [{ to: '0xa', amount: 5, timestamp: now - 1000 }, { to: '0xb', amount: 5, timestamp: now - 1000 },
      { to: '0xc', amount: 5, timestamp: now - 1000 }, { to: '0xd', amount: 5, timestamp: now - 1000 }];
    const result = engine.evaluate({ to: '0xbrandnew', amount: 1, timestamp: now }, { recentPayments: recent });
    expect(result.allowed).toBe(false);
    expect(result.requires_approval).toBe(false);
    expect(result.reason).toContain('Hourly spend');
  });

  it('still holds a new recipient for approval when within caps', () => {
    const engine = new PolicyEngine();
    const result = engine.evaluate({ to: '0xbrandnew', amount: 1 });
    expect(result.requires_approval).toBe(true);
    expect(result.reason).toContain('first_seen_hold');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])('blocks an invalid amount (%s)', (amount) => {
    const engine = new PolicyEngine({
      defaults: { on_violation: 'block', max_per_payment_usd: 50, max_per_day_usd: 500, max_per_hour_usd: 100 },
      recipients: { allow: [], deny: [], first_seen_hold: false },
      detectors: { prompt_injection: false, intent_mismatch: false, drain_pattern: false },
      kill_switch: { freeze_on_violation: false },
      approval: { threshold_usd: 100 },
    });
    const result = engine.evaluate({ to: '0xanyone', amount });
    expect(result.allowed).toBe(false);
    expect(result.requires_approval).toBe(false);
    expect(result.reason).toContain('Invalid payment amount');
  });

  it('applies the daily cap even to allow-listed recipients outside the hourly window', () => {
    const engine = new PolicyEngine({ recipients: { allow: ['0xgood'], deny: [], first_seen_hold: true } } as never);
    const now = 100_000_000;
    const recent = Array.from({ length: 10 }, () => ({
      to: '0xgood', amount: 5, timestamp: now - 7_200_000,
    }));
    const result = engine.evaluate({ to: '0xgood', amount: 1, timestamp: now }, { recentPayments: recent });
    expect(result.allowed).toBe(false);
    expect(result.requires_approval).toBe(false);
    expect(result.reason).toContain('Daily spend');
  });

  it('does not share recipient lists between engines', () => {
    const first = new PolicyEngine();
    first.getConfig().recipients.deny.push('0xbad');
    const second = new PolicyEngine();
    expect(second.getConfig().recipients.deny).toEqual([]);
    const fromPartial = new PolicyEngine({ recipients: { first_seen_hold: false } } as never);
    expect(fromPartial.getConfig().recipients.deny).toEqual([]);
  });
  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])('rejects invalid payment history amounts (%s)', (amount) => {
    const engine = new PolicyEngine({ recipients: { allow: ['0xgood'], deny: [], first_seen_hold: true } } as never);
    const result = engine.evaluate(
      { to: '0xgood', amount: 1, timestamp: 1000 },
      { recentPayments: [{ to: '0xgood', amount, timestamp: 1000 }] },
    );
    expect(result.allowed).toBe(false);
    expect(result.requires_approval).toBe(false);
    expect(result.reason).toContain('Invalid payment history');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid payment history timestamps (%s)', (timestamp) => {
    const engine = new PolicyEngine({ recipients: { allow: ['0xgood'], deny: [], first_seen_hold: true } } as never);
    const result = engine.evaluate(
      { to: '0xgood', amount: 1, timestamp: 1000 },
      { recentPayments: [{ to: '0xgood', amount: 1, timestamp }] },
    );
    expect(result.allowed).toBe(false);
    expect(result.requires_approval).toBe(false);
    expect(result.reason).toContain('Invalid payment history');
  });
  it.each([Number.NaN, Number.POSITIVE_INFINITY])('rejects an invalid evaluation timestamp (%s)', (timestamp) => {
    const engine = new PolicyEngine({ recipients: { allow: ['0xgood'], deny: [], first_seen_hold: true } } as never);
    const result = engine.evaluate(
      { to: '0xgood', amount: 1, timestamp },
      { recentPayments: [{ to: '0xgood', amount: 1, timestamp: 1000 }] },
    );
    expect(result.allowed).toBe(false);
    expect(result.requires_approval).toBe(false);
    expect(result.reason).toContain('Invalid payment history');
  });
});
