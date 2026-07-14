import { todayStr } from './utils.js';

export const state = {
  session: null,
  profile: null,
  currentView: 'auth',
  rooms: [],
  todayCounts: {},
  activeRooms: new Set(),
  currentRoomId: null,
  currentDate: todayStr(),
  reservations: [],
};
