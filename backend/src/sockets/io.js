'use strict';
/** Holder for the Socket.IO server so services can emit without circular imports. */
let io = null;
module.exports = {
  setIO: (instance) => { io = instance; },
  getIO: () => io,
  emitToUser: (userId, event, payload) => { if (io) io.to(`user:${userId}`).emit(event, payload); },
  emitToStaff: (event, payload) => { if (io) io.to('staff').emit(event, payload); },
  emitToRoom: (room, event, payload) => { if (io) io.to(room).emit(event, payload); },
};
