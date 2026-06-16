import {
  EventSourcedSystem,
  Aggregate,
  BankAccountState,
  bankAccountDefinition,
  SideEffect,
} from './index';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

class TestRunner {
  private results: TestResult[] = [];

  test(name: string, fn: () => void): void {
    try {
      fn();
      this.results.push({ name, passed: true });
      console.log(`  ✅ ${name}`);
    } catch (error) {
      this.results.push({
        name,
        passed: false,
        error: error instanceof Error ? error.message : String(error),
      });
      console.log(`  ❌ ${name}: ${error}`);
    }
  }

  assert(condition: boolean, message: string): void {
    if (!condition) {
      throw new Error(message);
    }
  }

  assertEqual<T>(actual: T, expected: T, message: string): void {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${message}\n    期望: ${JSON.stringify(expected)}\n    实际: ${JSON.stringify(actual)}`);
    }
  }

  summary(): { total: number; passed: number; failed: number } {
    const total = this.results.length;
    const passed = this.results.filter(r => r.passed).length;
    const failed = total - passed;
    return { total, passed, failed };
  }
}

function runTests(): void {
  console.log('\n🧪 事件驱动时间旅行系统 - 单元测试\n');

  const runner = new TestRunner();
  const accountId = 'TEST-ACC-001';

  console.log('\n📁 模块一: 事件存储与聚合根');

  runner.test('创建账户并应用事件', () => {
    const system = new EventSourcedSystem<BankAccountState>(accountId, bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '测试用户', overdraftLimit: 500 });
    });

    runner.assertEqual(system.getVersion(), 1, '版本应为1');
    runner.assertEqual(system.getState().owner, '测试用户', '户主应为测试用户');
    runner.assertEqual(system.getState().isActive, true, '账户应处于激活状态');
  });

  runner.test('存款增加余额', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-002', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '张三' });
      agg.raiseEvent('DepositMade', { amount: 1000, transactionId: 't1' });
    });

    runner.assertEqual(system.getState().balance, 1000, '余额应为1000');
    runner.assertEqual(system.getState().transactions.length, 1, '应有1条交易记录');
  });

  runner.test('取款减少余额', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-003', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '李四', overdraftLimit: 0 });
      agg.raiseEvent('DepositMade', { amount: 1000, transactionId: 't1' });
      agg.raiseEvent('WithdrawalMade', { amount: 300, transactionId: 't2' });
    });

    runner.assertEqual(system.getState().balance, 700, '余额应为700');
  });

  runner.test('透支限额防护', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-004', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '王五', overdraftLimit: 100 });
      agg.raiseEvent('DepositMade', { amount: 50, transactionId: 't1' });
      agg.raiseEvent('WithdrawalMade', { amount: 200, transactionId: 't2' });
    });

    runner.assertEqual(system.getState().balance, 50, '超额取款不应生效，余额保持50');
    runner.assertEqual(system.getVersion(), 3, '事件仍会记录但状态不变');
  });

  console.log('\n📁 模块二: 事件历史与重建');

  runner.test('完整事件历史可追溯', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-005', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '赵六' });
    });
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('DepositMade', { amount: 500, transactionId: 't1' });
    });
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('WithdrawalMade', { amount: 200, transactionId: 't2' });
    });

    const events = system.getEventHistory();
    runner.assertEqual(events.length, 3, '应有3个事件');
    runner.assertEqual(events[0].type, 'AccountCreated', '第一个事件是账户创建');
    runner.assertEqual(events[1].type, 'DepositMade', '第二个事件是存款');
    runner.assertEqual(events[2].type, 'WithdrawalMade', '第三个事件是取款');
  });

  runner.test('从事件历史重建状态', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-006', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '孙七' });
      agg.raiseEvent('DepositMade', { amount: 2000, transactionId: 't1' });
      agg.raiseEvent('WithdrawalMade', { amount: 500, transactionId: 't2' });
    });

    const expectedBalance = system.getState().balance;
    system.rebuildFromHistory();
    
    runner.assertEqual(system.getState().balance, expectedBalance, '重建后余额应一致');
  });

  console.log('\n📁 模块三: 确定性验证');

  runner.test('多次重放结果一致（确定性）', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-007', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '周八', overdraftLimit: 1000 });
      agg.raiseEvent('DepositMade', { amount: 5000, transactionId: 't1' });
      agg.raiseEvent('WithdrawalMade', { amount: 2000, transactionId: 't2' });
      agg.raiseEvent('DepositMade', { amount: 3000, transactionId: 't3' });
    });

    const result = system.timeTravel.verifyDeterminism(10);
    runner.assert(result.isDeterministic, '10次重放结果应完全一致');
  });

  console.log('\n📁 模块四: 状态快照');

  runner.test('自动创建快照', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-008', bankAccountDefinition);
    system.setSnapshotInterval(3);

    for (let i = 0; i < 7; i++) {
      system.executeCommand((agg: Aggregate<BankAccountState>) => {
        if (i === 0) {
          agg.raiseEvent('AccountCreated', { owner: '吴九' });
        } else {
          agg.raiseEvent('DepositMade', { amount: 100, transactionId: `t${i}` });
        }
      });
    }

    const snapshots = system.timeTravel.getAvailableSnapshots();
    runner.assert(snapshots.length >= 2, `应至少有2个快照（每3个事件一个），实际有 ${snapshots.length} 个`);
  });

  runner.test('使用快照加速回放', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-009', bankAccountDefinition);
    system.setSnapshotInterval(5);

    for (let i = 0; i < 12; i++) {
      system.executeCommand((agg: Aggregate<BankAccountState>) => {
        if (i === 0) {
          agg.raiseEvent('AccountCreated', { owner: '郑十' });
        } else {
          agg.raiseEvent('DepositMade', { amount: 100, transactionId: `t${i}` });
        }
      });
    }

    const result = system.timeTravel.replayToVersion(12, { useSnapshots: true });
    
    runner.assert(result.fromSnapshot !== null, '应使用了快照进行加速');
    runner.assertEqual(result.finalVersion, 12, '最终版本应为12');
    runner.assertEqual(result.state.balance, 1100, '余额应为1100（11次存款×100）');
  });

  runner.test('手动创建快照', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-010', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '冯十一' });
      agg.raiseEvent('DepositMade', { amount: 500, transactionId: 't1' });
    });

    system.takeSnapshot();
    const snapshots = system.timeTravel.getAvailableSnapshots();
    
    runner.assertEqual(snapshots.length, 1, '应有1个手动创建的快照');
    runner.assertEqual(snapshots[0].version, 2, '快照版本应为2');
  });

  console.log('\n📁 模块五: 时间旅行回放');

  runner.test('回放到指定版本', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-011', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '陈十二' });
      agg.raiseEvent('DepositMade', { amount: 1000, transactionId: 't1' });
      agg.raiseEvent('WithdrawalMade', { amount: 300, transactionId: 't2' });
      agg.raiseEvent('DepositMade', { amount: 500, transactionId: 't3' });
    });

    const result = system.timeTravel.replayToVersion(2);
    runner.assertEqual(result.finalVersion, 2, '回放到版本2');
    runner.assertEqual(result.state.balance, 1000, 'v2时余额应为1000（存款后，取款前）');
  });

  runner.test('逐步前进回放', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-012', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '褚十三' });
      agg.raiseEvent('DepositMade', { amount: 100, transactionId: 't1' });
      agg.raiseEvent('DepositMade', { amount: 200, transactionId: 't2' });
      agg.raiseEvent('DepositMade', { amount: 300, transactionId: 't3' });
    });

    const r1 = system.timeTravel.stepForward(0, 2);
    runner.assertEqual(r1.finalVersion, 2, '前进2步到v2');
    runner.assertEqual(r1.state.balance, 100, 'v2时余额100');

    const r2 = system.timeTravel.stepForward(2, 2);
    runner.assertEqual(r2.finalVersion, 4, '再前进2步到v4');
    runner.assertEqual(r2.state.balance, 600, 'v4时余额600');
  });

  runner.test('逐步后退回放', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-013', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '卫十四' });
      agg.raiseEvent('DepositMade', { amount: 500, transactionId: 't1' });
      agg.raiseEvent('WithdrawalMade', { amount: 100, transactionId: 't2' });
    });

    const result = system.timeTravel.stepBackward(3, 2);
    runner.assertEqual(result.finalVersion, 1, '回退2步到v1');
    runner.assertEqual(result.state.balance, 0, 'v1时余额为0（刚创建账户）');
  });

  console.log('\n📁 模块六: 副作用拦截');

  runner.test('Live模式副作用真实执行', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-014', bankAccountDefinition);
    
    let executedCount = 0;
    system.sideEffectManager.registerHandler('test_effect', (effect: SideEffect, mode) => {
      if (mode === 'live') {
        executedCount++;
      }
    });

    system.eventBus.subscribe('DepositMade', (event, mode) => {
      system.sideEffectManager.triggerFromEvent(event, 'test_effect', { value: 42 });
    });

    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '蒋十五' });
      agg.raiseEvent('DepositMade', { amount: 100, transactionId: 't1' });
    });

    runner.assertEqual(executedCount, 1, 'Live模式应执行1次副作用');
  });

  runner.test('Replay模式副作用被拦截', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-015', bankAccountDefinition);
    
    let liveCount = 0;
    let replayCount = 0;
    
    system.sideEffectManager.registerHandler('test_effect', (effect: SideEffect, mode) => {
      if (mode === 'live') liveCount++;
      if (mode === 'replay') replayCount++;
    });

    system.eventBus.subscribe('DepositMade', (event, mode) => {
      system.sideEffectManager.triggerFromEvent(event, 'test_effect', { value: 42 });
    });

    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '沈十六' });
      agg.raiseEvent('DepositMade', { amount: 100, transactionId: 't1' });
    });

    system.timeTravel.replayToVersion(2, { publishEvents: true });

    runner.assertEqual(liveCount, 1, 'Live模式执行1次');
    runner.assertEqual(replayCount, 0, 'Replay模式应拦截，不真实执行');
    
    const captured = system.sideEffectManager.getCapturedEffects('replay');
    runner.assert(captured.length > 0, 'Replay模式应捕获到副作用记录');
  });

  console.log('\n📁 模块七: 分支推演 (What-If)');

  runner.test('创建分支并添加假设事件', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-016', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '韩十七' });
      agg.raiseEvent('DepositMade', { amount: 500, transactionId: 't1' });
    });

    const branchId = system.whatIf.createBranch('test-branch', 2);
    runner.assert(branchId.length > 0, '应返回分支ID');

    system.whatIf.addHypotheticalEvent(branchId, 'DepositMade', {
      amount: 1000,
      transactionId: 'hypo-1',
    });

    const branchEvents = system.whatIf.getBranchEvents(branchId);
    runner.assertEqual(branchEvents.length, 1, '分支应有1个假设事件');
  });

  runner.test('What-If 推演结果正确', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-017', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '杨十八' });
      agg.raiseEvent('DepositMade', { amount: 500, transactionId: 't1' });
    });

    const branchId = system.whatIf.createBranch('scenario-a', 2);
    system.whatIf.addHypotheticalEvent(branchId, 'DepositMade', {
      amount: 2000,
      transactionId: 'hypo-1',
    });
    system.whatIf.addHypotheticalEvent(branchId, 'WithdrawalMade', {
      amount: 300,
      transactionId: 'hypo-2',
    });

    const result = system.whatIf.runWhatIf(branchId);
    runner.assertEqual(result.state.balance, 2200, '分支推演余额: 500 + 2000 - 300 = 2200');
    runner.assertEqual(result.hypotheticalEvents.length, 2, '应有2个假设事件');
  });

  runner.test('What-If 不影响主线状态', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-018', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '朱十九' });
      agg.raiseEvent('DepositMade', { amount: 1000, transactionId: 't1' });
    });

    const mainBalanceBefore = system.getState().balance;
    const mainVersionBefore = system.getVersion();

    const branchId = system.whatIf.createBranch('test-isolation', 2);
    system.whatIf.addHypotheticalEvent(branchId, 'DepositMade', {
      amount: 99999,
      transactionId: 'hypo-1',
    });
    system.whatIf.runWhatIf(branchId);

    const mainBalanceAfter = system.getState().balance;
    const mainVersionAfter = system.getVersion();

    runner.assertEqual(mainBalanceBefore, mainBalanceAfter, '主线余额不应受分支影响');
    runner.assertEqual(mainVersionBefore, mainVersionAfter, '主线版本不应受分支影响');
  });

  runner.test('主线与分支对比', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-019', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '秦二十', overdraftLimit: 0 });
      agg.raiseEvent('DepositMade', { amount: 1000, transactionId: 't1' });
      agg.raiseEvent('WithdrawalMade', { amount: 200, transactionId: 't2' });
    });

    const branchId = system.whatIf.createBranch('higher-deposit', 1);
    system.whatIf.addHypotheticalEvent(branchId, 'DepositMade', {
      amount: 5000,
      transactionId: 'hypo-1',
    });

    const comparison = system.whatIf.compareWithMainline(branchId);
    runner.assert(comparison.differences.length > 0, '分支与主线应有差异');
  });

  console.log('\n📁 模块八: 并发控制');

  runner.test('乐观并发控制 - 版本冲突检测', () => {
    const system = new EventSourcedSystem<BankAccountState>('TEST-020', bankAccountDefinition);
    
    system.executeCommand((agg: Aggregate<BankAccountState>) => {
      agg.raiseEvent('AccountCreated', { owner: '尤廿一' });
    });

    let errorThrown = false;
    try {
      system['eventStore'].appendEvents(accountId, [], 999);
    } catch {
      errorThrown = true;
    }

    runner.assert(errorThrown, '版本不匹配时应抛出并发冲突错误');
  });

  console.log('\n' + '='.repeat(60));
  const summary = runner.summary();
  console.log(`\n📊 测试结果: ${summary.passed}/${summary.total} 通过`);
  
  if (summary.failed === 0) {
    console.log('🎉 所有测试通过！\n');
  } else {
    console.log(`⚠️  ${summary.failed} 个测试失败\n`);
    process.exitCode = 1;
  }
}

runTests();
