import type { Server as SocketIOServer } from 'socket.io';

let socketServerInstance: SocketIOServer | null = null;

export function registerGatewaySocketServer(io: SocketIOServer) {
  socketServerInstance = io;

  // Handle gateway-specific room subscriptions
  io.on('connection', (socket) => {
    // Admin room join
    socket.on('gateway:admin:join', (data: { token?: string } | undefined) => {
      // Allow joining admin stream
      socket.join('gateway:admin:stream');
      socket.emit('gateway:admin:joined', { ok: true, room: 'gateway:admin:stream' });
    });

    socket.on('gateway:admin:leave', () => {
      socket.leave('gateway:admin:stream');
    });

    // User deposit tracking room join
    socket.on('gateway:user:track_deposit', (data: { depositId: string }) => {
      if (data?.depositId) {
        socket.join(`user:deposit:${data.depositId}`);
        socket.emit('gateway:user:tracking', { depositId: data.depositId });
      }
    });

    socket.on('gateway:user:untrack_deposit', (data: { depositId: string }) => {
      if (data?.depositId) {
        socket.leave(`user:deposit:${data.depositId}`);
      }
    });
  });
}

export function getGatewayIO(): SocketIOServer | null {
  return socketServerInstance;
}

export interface SmsNewReceivedPayload {
  trxId: string;
  provider: 'BKASH' | 'NAGAD' | 'ROCKET';
  amount: number;
  senderNumber: string;
  simSlot: number;
  rawMessage: string;
  receivedAt: string;
  status: 'UNCLAIMED' | 'MATCHED';
}

export interface DeviceHeartbeatPayload {
  deviceKey: string;
  batteryLevel: number;
  isCharging: boolean;
  networkType: string;
  lastHeartbeat: string;
  isOnline: boolean;
}

export interface TransactionMatchedPayload {
  trxId: string;
  depositId: string;
  userId: string;
  amount: number;
  provider: string;
  matchedAt: string;
  matchType: 'AUTOMATIC' | 'MANUAL_ADMIN';
}

export interface DepositStatusChangedPayload {
  depositId: string;
  status: 'COMPLETED' | 'REJECTED';
  amount: number;
  trxId: string;
}

export const gatewayEvents = {
  emitNewSms(payload: SmsNewReceivedPayload) {
    if (!socketServerInstance) return;
    socketServerInstance.to('gateway:admin:stream').emit('sms:new_received', payload);
  },

  emitDeviceHeartbeat(payload: DeviceHeartbeatPayload) {
    if (!socketServerInstance) return;
    socketServerInstance.to('gateway:admin:stream').emit('device:heartbeat_update', payload);
  },

  emitTransactionMatched(payload: TransactionMatchedPayload) {
    if (!socketServerInstance) return;
    socketServerInstance.to('gateway:admin:stream').emit('transaction:matched', payload);
    // Also notify the player's room
    socketServerInstance.to(`user:deposit:${payload.depositId}`).emit('deposit:status_changed', {
      depositId: payload.depositId,
      status: 'COMPLETED',
      amount: payload.amount,
      trxId: payload.trxId,
    });
  },

  emitDepositStatusChanged(depositId: string, payload: DepositStatusChangedPayload) {
    if (!socketServerInstance) return;
    socketServerInstance.to(`user:deposit:${depositId}`).emit('deposit:status_changed', payload);
  },
};
