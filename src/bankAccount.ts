import { createAggregateDefinition } from './aggregate';

export interface BankAccountState {
  accountId: string;
  owner: string;
  balance: number;
  currency: string;
  isActive: boolean;
  transactions: TransactionRecord[];
  overdraftLimit: number;
  createdAt: number | null;
  lastUpdatedAt: number | null;
}

export interface TransactionRecord {
  id: string;
  type: 'deposit' | 'withdrawal' | 'transfer_in' | 'transfer_out';
  amount: number;
  balanceAfter: number;
  timestamp: number;
  description: string;
}

export const initialBankAccountState: BankAccountState = {
  accountId: '',
  owner: '',
  balance: 0,
  currency: 'CNY',
  isActive: false,
  transactions: [],
  overdraftLimit: 0,
  createdAt: null,
  lastUpdatedAt: null,
};

export const bankAccountDefinition = createAggregateDefinition<BankAccountState>(
  'BankAccount',
  initialBankAccountState,
  {
    AccountCreated: (state, event) => {
      return {
        ...state,
        accountId: event.aggregateId,
        owner: event.payload.owner,
        currency: event.payload.currency || 'CNY',
        overdraftLimit: event.payload.overdraftLimit || 0,
        isActive: true,
        createdAt: event.timestamp,
        lastUpdatedAt: event.timestamp,
      };
    },

    DepositMade: (state, event) => {
      const newBalance = state.balance + event.payload.amount;
      return {
        ...state,
        balance: newBalance,
        lastUpdatedAt: event.timestamp,
        transactions: [
          ...state.transactions,
          {
            id: event.payload.transactionId || event.id,
            type: 'deposit',
            amount: event.payload.amount,
            balanceAfter: newBalance,
            timestamp: event.timestamp,
            description: event.payload.description || '',
          },
        ],
      };
    },

    WithdrawalMade: (state, event) => {
      const newBalance = state.balance - event.payload.amount;
      if (newBalance < -state.overdraftLimit) {
        return state;
      }
      return {
        ...state,
        balance: newBalance,
        lastUpdatedAt: event.timestamp,
        transactions: [
          ...state.transactions,
          {
            id: event.payload.transactionId || event.id,
            type: 'withdrawal',
            amount: event.payload.amount,
            balanceAfter: newBalance,
            timestamp: event.timestamp,
            description: event.payload.description || '',
          },
        ],
      };
    },

    TransferSent: (state, event) => {
      const newBalance = state.balance - event.payload.amount;
      if (newBalance < -state.overdraftLimit) {
        return state;
      }
      return {
        ...state,
        balance: newBalance,
        lastUpdatedAt: event.timestamp,
        transactions: [
          ...state.transactions,
          {
            id: event.payload.transactionId || event.id,
            type: 'transfer_out',
            amount: event.payload.amount,
            balanceAfter: newBalance,
            timestamp: event.timestamp,
            description: `转账至 ${event.payload.toAccountId}`,
          },
        ],
      };
    },

    TransferReceived: (state, event) => {
      const newBalance = state.balance + event.payload.amount;
      return {
        ...state,
        balance: newBalance,
        lastUpdatedAt: event.timestamp,
        transactions: [
          ...state.transactions,
          {
            id: event.payload.transactionId || event.id,
            type: 'transfer_in',
            amount: event.payload.amount,
            balanceAfter: newBalance,
            timestamp: event.timestamp,
            description: `转账来自 ${event.payload.fromAccountId}`,
          },
        ],
      };
    },

    AccountClosed: (state, event) => {
      return {
        ...state,
        isActive: false,
        lastUpdatedAt: event.timestamp,
      };
    },

    OverdraftLimitChanged: (state, event) => {
      return {
        ...state,
        overdraftLimit: event.payload.newLimit,
        lastUpdatedAt: event.timestamp,
      };
    },

    OwnerChanged: (state, event) => {
      return {
        ...state,
        owner: event.payload.newOwner,
        lastUpdatedAt: event.timestamp,
      };
    },
  }
);
