import type { NetworkCarState, RoomInfo, TrackId } from './types';

export type ClientMessage =
  | {
      type: 'room:create';
      name: string;
      liveryId: string;
      trackId: TrackId;
      totalLaps: number;
      fillAI: boolean;
    }
  | {
      type: 'room:join';
      code: string;
      name: string;
      liveryId: string;
    }
  | {
      type: 'room:quick';
      name: string;
      liveryId: string;
      trackId: TrackId;
    }
  | {
      type: 'room:leave';
    }
  | {
      type: 'room:update';
      trackId?: TrackId;
      totalLaps?: number;
      fillAI?: boolean;
    }
  | {
      type: 'player:update';
      name?: string;
      liveryId?: string;
      ready?: boolean;
    }
  | {
      type: 'race:start';
    }
  | {
      type: 'race:reset';
    }
  | {
      type: 'car:state';
      state: NetworkCarState;
    }
  | {
      type: 'ping';
      t: number;
    };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      serverTime: number;
    }
  | {
      type: 'room:state';
      room: RoomInfo;
    }
  | {
      type: 'room:left';
    }
  | {
      type: 'race:countdown';
      room: RoomInfo;
      countdownEndAt: number;
      raceStartAt: number;
      serverTime: number;
    }
  | {
      type: 'race:snapshot';
      states: NetworkCarState[];
      serverTime: number;
    }
  | {
      type: 'race:finished';
      room: RoomInfo;
    }
  | {
      type: 'error';
      message: string;
    }
  | {
      type: 'pong';
      t: number;
      serverTime: number;
    };
