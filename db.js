// db.js — Simple JSON database for storing site connections
const low  = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');

const adapter = new FileSync('db.json');
const db = low(adapter);

// Default structure
db.defaults({ sites: {}, sessions: {} }).write();

module.exports = {

  // Kisi chat ke liye site connection save karo
  saveSite(chatId, siteUrl, apiKey, siteName) {
    db.set(`sites.${chatId}`, { siteUrl, apiKey, siteName, connectedAt: new Date().toISOString() }).write();
  },

  // Chat ke liye saved site nikalo
  getSite(chatId) {
    return db.get(`sites.${chatId}`).value() || null;
  },

  // Chat ki site hata do
  removeSite(chatId) {
    db.unset(`sites.${chatId}`).write();
  },

  // User ka active session save karo (post banate waqt state track karne ke liye)
  saveSession(userId, data) {
    db.set(`sessions.${userId}`, data).write();
  },

  // User ka session nikalo
  getSession(userId) {
    return db.get(`sessions.${userId}`).value() || null;
  },

  // Session delete karo
  clearSession(userId) {
    db.unset(`sessions.${userId}`).write();
  },
};
