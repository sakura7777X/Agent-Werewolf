import type { RoomStatus } from '@shared/room/model.ts';

export const STATUS_NAME: Record<RoomStatus, string> = {
  LOBBY: '等待入座', STARTING: '即将开局', PLAYING: '进行中', INTERMISSION: '局间休息', FINISHED: '已结束', CLOSED: '已关闭',
};
