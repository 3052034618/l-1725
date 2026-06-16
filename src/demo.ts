import {
  EventSourcedSystem,
  Aggregate,
  BankAccountState,
  bankAccountDefinition,
  SideEffect,
} from './index';

function printSeparator(title: string): void {
  console.log('\n' + '='.repeat(60));
  console.log(`  ${title}`);
  console.log('='.repeat(60));
}

function printState(state: BankAccountState, label: string = '当前状态'): void {
  console.log(`\n[${label}]`);
  console.log(`  账户: ${state.accountId}`);
  console.log(`  户主: ${state.owner}`);
  console.log(`  余额: ${state.balance} ${state.currency}`);
  console.log(`  状态: ${state.isActive ? '正常' : '已关闭'}`);
  console.log(`  透支额度: ${state.overdraftLimit}`);
  console.log(`  交易次数: ${state.transactions.length}`);
}

function printEvent(event: any, index?: number): void {
  const prefix = index !== undefined ? `  ${index}. ` : '  ';
  console.log(`${prefix}[v${event.version}] ${event.type}: ${JSON.stringify(event.payload)}`);
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  console.log('\n🚀 事件驱动时间旅行调试系统 - 完整演示');
  console.log('   银行账户示例应用\n');

  const accountId = 'ACC-2024-0001';
  const system = new EventSourcedSystem<BankAccountState>(
    accountId,
    bankAccountDefinition
  );

  system.setSnapshotInterval(5);

  // ============================================================
  // 一、副作用注册（演示重放时的副作用拦截）
  // ============================================================
  printSeparator('一、注册副作用处理器');

  let emailSentCount = 0;
  let smsSentCount = 0;

  system.sideEffectManager.registerHandler('send_email', (effect: SideEffect, mode) => {
    if (mode === 'live') {
      emailSentCount++;
      console.log(`  📧 [真实发送] 邮件通知: ${effect.payload.subject} (收件人: ${effect.payload.to})`);
    } else {
      console.log(`  📧 [已拦截-${mode}] 邮件通知: ${effect.payload.subject}`);
    }
  });

  system.sideEffectManager.registerHandler('send_sms', (effect: SideEffect, mode) => {
    if (mode === 'live') {
      smsSentCount++;
      console.log(`  📱 [真实发送] 短信通知: ${effect.payload.content} (手机号: ${effect.payload.phone})`);
    } else {
      console.log(`  📱 [已拦截-${mode}] 短信通知: ${effect.payload.content}`);
    }
  });

  system.eventBus.subscribe('DepositMade', (event, mode) => {
    system.sideEffectManager.triggerFromEvent(event, 'send_email', {
      to: 'user@example.com',
      subject: `存款通知: +${event.payload.amount}元`,
    });
  });

  system.eventBus.subscribe('WithdrawalMade', (event, mode) => {
    system.sideEffectManager.triggerFromEvent(event, 'send_sms', {
      phone: '13800138000',
      content: `您的账户支出 ${event.payload.amount} 元`,
    });
  });

  console.log('  ✅ 已注册邮件和短信副作用处理器');

  // ============================================================
  // 二、正常运行 - 执行一系列操作
  // ============================================================
  printSeparator('二、正常模式 - 执行一系列账户操作');

  console.log('\n📝 创建账户...');
  system.executeCommand((agg: Aggregate<BankAccountState>) => {
    agg.raiseEvent('AccountCreated', {
      owner: '张三',
      currency: 'CNY',
      overdraftLimit: 1000,
    });
  });
  printState(system.getState(), '创建后');

  await sleep(10);
  console.log('\n💰 存款 5000 元...');
  system.executeCommand((agg: Aggregate<BankAccountState>) => {
    agg.raiseEvent('DepositMade', {
      amount: 5000,
      transactionId: 'TXN-001',
      description: '工资入账',
    });
  });
  printState(system.getState(), '存款5000后');

  await sleep(10);
  console.log('\n💸 取款 2000 元...');
  system.executeCommand((agg: Aggregate<BankAccountState>) => {
    agg.raiseEvent('WithdrawalMade', {
      amount: 2000,
      transactionId: 'TXN-002',
      description: '日常消费',
    });
  });
  printState(system.getState(), '取款2000后');

  await sleep(10);
  console.log('\n💰 存款 3000 元...');
  system.executeCommand((agg: Aggregate<BankAccountState>) => {
    agg.raiseEvent('DepositMade', {
      amount: 3000,
      transactionId: 'TXN-003',
      description: '奖金',
    });
  });
  printState(system.getState(), '存款3000后');

  await sleep(10);
  console.log('\n💸 取款 1500 元...');
  system.executeCommand((agg: Aggregate<BankAccountState>) => {
    agg.raiseEvent('WithdrawalMade', {
      amount: 1500,
      transactionId: 'TXN-004',
      description: '房租',
    });
  });
  printState(system.getState(), '取款1500后');

  await sleep(10);
  console.log('\n💰 存款 8000 元...');
  system.executeCommand((agg: Aggregate<BankAccountState>) => {
    agg.raiseEvent('DepositMade', {
      amount: 8000,
      transactionId: 'TXN-005',
      description: '投资收益',
    });
  });
  printState(system.getState(), '最终状态');

  console.log(`\n  📊 副作用统计: 邮件 ${emailSentCount} 封, 短信 ${smsSentCount} 条`);

  // ============================================================
  // 三、查看事件历史
  // ============================================================
  printSeparator('三、完整事件流历史');
  const allEvents = system.getEventHistory();
  console.log(`  共 ${allEvents.length} 个事件:\n`);
  allEvents.forEach((e, i) => printEvent(e, i + 1));

  // ============================================================
  // 四、状态快照
  // ============================================================
  printSeparator('四、状态快照');
  const snapshots = system.timeTravel.getAvailableSnapshots();
  console.log(`  共 ${snapshots.length} 个快照:`);
  snapshots.forEach(s => {
    console.log(`  - v${s.version}: ${new Date(s.timestamp).toISOString()}`);
  });
  console.log('\n  💡 每5个事件自动创建一个快照，用于加速回放到历史时刻');

  // ============================================================
  // 五、确定性验证
  // ============================================================
  printSeparator('五、确定性验证');
  console.log('  验证: 同一事件序列多次重放，是否得到完全相同的状态...\n');
  
  const verifyResult = system.timeTravel.verifyDeterminism(5);
  console.log(`  ✅ 确定性验证结果: ${verifyResult.isDeterministic ? '通过' : '失败'}`);
  console.log(`  共进行 ${verifyResult.results.length} 次重放`);
  if (verifyResult.mismatches.length > 0) {
    verifyResult.mismatches.forEach(m => console.log(`  ❌ ${m}`));
  } else {
    console.log('  所有重放结果完全一致，系统满足确定性要求');
  }

  // ============================================================
  // 六、时间旅行 - 回放到历史时刻
  // ============================================================
  printSeparator('六、时间旅行 - 回放到历史版本');

  console.log('\n🎯 回放到版本 3（第一次取款后，余额3000元）...');
  const replayResult1 = system.timeTravel.replayToVersion(3, { useSnapshots: false });
  printState(replayResult1.state, '回放 v3');
  console.log(`  重放事件数: ${replayResult1.eventsApplied.length}（从头重放）`);
  console.log(`  起始快照: ${replayResult1.fromSnapshot ? `v${replayResult1.fromSnapshot.version}` : '无（从零开始）'}`);

  console.log('\n🎯 使用快照加速回放到版本 5...');
  const replayResult2 = system.timeTravel.replayToVersion(5, { useSnapshots: true });
  printState(replayResult2.state, '回放 v5（使用快照加速）');
  console.log(`  起始快照版本: v${replayResult2.fromSnapshot?.version || 0}`);
  console.log(`  增量重放事件数: ${replayResult2.eventsApplied.length}`);
  console.log(`  最终版本: v${replayResult2.finalVersion}`);

  const beforeEffectsCount = system.sideEffectManager.getStats().executed;
  console.log(`\n  🔍 副作用拦截验证:`);
  console.log(`     回放前真实执行的副作用数: ${beforeEffectsCount}`);
  console.log(`     回放期间副作用被拦截，不会重复发送邮件/短信`);

  const capturedReplayEffects = system.sideEffectManager.getCapturedEffects('replay');
  console.log(`     回放模式下捕获的副作用数: ${capturedReplayEffects.length}`);
  capturedReplayEffects.forEach(e => {
    console.log(`       - [拦截] ${e.type}: ${JSON.stringify(e.payload)}`);
  });

  // ============================================================
  // 七、逐步回放（单步调试）
  // ============================================================
  printSeparator('七、逐步回放（单步调试）');

  console.log('\n  从版本 2 开始，逐步向前...');
  let currentVersion = 2;
  
  for (let i = 0; i < 3; i++) {
    const result = system.timeTravel.stepForward(currentVersion, 1);
    currentVersion = result.finalVersion;
    console.log(`  第 ${i + 1} 步 → v${result.finalVersion}: 余额 = ${(result.state as BankAccountState).balance}`);
  }

  console.log('\n  从版本 5 开始，逐步回退...');
  currentVersion = 5;
  
  for (let i = 0; i < 2; i++) {
    const result = system.timeTravel.stepBackward(currentVersion, 1);
    currentVersion = result.finalVersion;
    console.log(`  第 ${i + 1} 步 ← v${result.finalVersion}: 余额 = ${(result.state as BankAccountState).balance}`);
  }

  // ============================================================
  // 八、分支推演（What-If）
  // ============================================================
  printSeparator('八、分支推演 (What-If Analysis)');

  console.log('\n🌿 场景: 如果在版本3之后，我们存入了 10000 元而不是继续原有操作...');
  console.log('  基准点: v3 (第一次取款后，余额 3000 元)\n');

  const branchId = system.whatIf.createBranch('high-deposit-scenario', 3);
  console.log(`  创建分支: high-deposit-scenario (ID: ${branchId.slice(0, 20)}...)`);

  console.log('\n  📝 在分支上添加假设事件...');
  system.whatIf.addHypotheticalEvent(branchId, 'DepositMade', {
    amount: 10000,
    transactionId: 'TXN-BRANCH-001',
    description: '假设大额存款',
  });

  system.whatIf.addHypotheticalEvent(branchId, 'WithdrawalMade', {
    amount: 500,
    transactionId: 'TXN-BRANCH-002',
    description: '假设消费',
  });

  console.log('  🧮 执行分支推演...\n');
  const whatIfResult = system.whatIf.runWhatIf(branchId);

  console.log('  分支最终状态:');
  console.log(`    余额: ${whatIfResult.state.balance} 元`);
  console.log(`    交易数: ${whatIfResult.state.transactions.length}`);
  console.log(`    基准版本: v${whatIfResult.baseEventIndex}`);
  console.log(`    假设事件数: ${whatIfResult.hypotheticalEvents.length}`);
  console.log(`    使用快照加速: ${whatIfResult.fromSnapshot ? '是' : '否'}`);

  console.log('\n  假设事件详情:');
  whatIfResult.hypotheticalEvents.forEach((e, i) => {
    console.log(`    ${i + 1}. [v${e.version}] ${e.type}: ${JSON.stringify(e.payload)}`);
  });

  console.log('\n📊 主线 vs 分支对比:');
  const comparison = system.whatIf.compareWithMainline(branchId);
  console.log(`  主线余额: ${comparison.mainlineState.balance} 元`);
  console.log(`  分支余额: ${comparison.branchState.balance} 元`);
  console.log(`  差异数: ${comparison.differences.length}`);
  
  comparison.differences.forEach(d => {
    console.log(`    - ${d}`);
  });

  const capturedWhatIfEffects = system.sideEffectManager.getCapturedEffects('whatif');
  console.log(`\n  🔍 What-If 模式副作用: 全部被拦截 (${capturedWhatIfEffects.length} 个)`);

  console.log('\n  📋 所有分支列表:');
  system.whatIf.listBranches().forEach(b => {
    console.log(`    - ${b.name}: 基准 v${b.baseEventIndex}, 假设事件 ${b.eventCount} 个`);
  });

  // ============================================================
  // 九、重建验证
  // ============================================================
  printSeparator('九、从历史重建状态');

  const currentBalance = system.getState().balance;
  console.log(`  当前状态余额: ${currentBalance}`);

  console.log('  重新从事件历史重建聚合根...');
  system.rebuildFromHistory();

  const rebuiltBalance = system.getState().balance;
  console.log(`  重建后余额: ${rebuiltBalance}`);
  console.log(`  一致性验证: ${currentBalance === rebuiltBalance ? '✅ 通过' : '❌ 失败'}`);

  // ============================================================
  // 十、最终总结
  // ============================================================
  printSeparator('十、系统核心特性总结');

  console.log(`
  ✅ 事件记录
     - 所有状态变化通过事件驱动
     - 完整事件流可追溯
     - 每个事件包含版本号、时间戳、元数据

  ✅ 确定性重放
     - 事件处理器是纯函数
     - 同样的事件序列 → 同样的最终状态
     - 消除随机性和外部依赖

  ✅ 状态快照
     - 自动定期创建快照（每 ${system['snapshotInterval']} 个事件）
     - 回放时从最近快照 + 增量事件
     - 大幅提升历史回放性能

  ✅ 副作用拦截
     - live 模式: 真实执行副作用
     - replay/whatif 模式: 拦截并记录，不重复执行
     - 避免重放时重复发邮件、短信等

  ✅ 分支推演 (What-If)
     - 在任意历史点创建分支
     - 叠加假设事件推演结果
     - 不影响主线事件流
     - 支持对比分支与主线差异

  ✅ 时间旅行
     - 回放到任意历史版本
     - 单步前进/后退调试
     - 快照加速快速定位
  `);

  printSeparator('演示完成');
  console.log('\n  🎉 感谢使用事件驱动时间旅行调试系统！\n');
}

main().catch(console.error);
