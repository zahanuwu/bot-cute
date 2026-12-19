const EventEmitter = require('events');

class SharedState extends EventEmitter {
  constructor() {
    super();
    this.roomPlayers = new Map(); // voiceChannelId -> trạng thái bài đang phát
    this.radioRooms = new Set();  // voiceChannelId đang bật chế độ Radio (Autoplay)
  }

  updateTrack(voiceChannelId, trackData) {
    if (!trackData) {
      this.roomPlayers.delete(voiceChannelId);
    } else {
      this.roomPlayers.set(voiceChannelId, trackData);
    }
    this.emit('trackUpdate', voiceChannelId, trackData);
  }

  getTrack(voiceChannelId) {
    return this.roomPlayers.get(voiceChannelId) || null;
  }
}

module.exports = new SharedState();
