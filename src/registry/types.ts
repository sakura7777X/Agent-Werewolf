// 房间索引的数据结构，网页也用。
import type { Mode } from '../engine/types.ts';
import type { RoomStatus } from '../room/model.ts';

export interface RoomIndex {
  roomCode: string;
  roomId: string;
  reportKey: string;
  mode: Mode;
  playerCount: number;
  games: number;
  status: RoomStatus;
  gameNo: number;
  joined: number;
  createdAt: number;
  closedAt: number | null;
  hasReport: boolean;
}

export type NewRoom = Pick<RoomIndex, 'roomCode' | 'roomId' | 'reportKey' | 'mode' | 'playerCount' | 'games' | 'createdAt'>;
