// wordpress.js — WordPress REST API ke saath communicate karne ke liye helper
const axios = require('axios');

// Base headers with API key
function getHeaders(apiKey) {
  return { 'X-TG-API-Key': apiKey, 'Content-Type': 'application/json' };
}

// Site verify karo
async function verifySite(siteUrl, apiKey) {
  const res = await axios.get(`${siteUrl}/wp-json/tgpub/v1/verify`, {
    headers: getHeaders(apiKey),
    timeout: 10000,
  });
  return res.data; // { status: 'ok', site: 'Site Name' }
}

// Categories fetch karo
async function getCategories(siteUrl, apiKey) {
  const res = await axios.get(`${siteUrl}/wp-json/tgpub/v1/categories`, {
    headers: getHeaders(apiKey),
    timeout: 10000,
  });
  return res.data; // [{ id, name }, ...]
}

// Post create karo
async function createPost(siteUrl, apiKey, { title, content, categoryId, imageUrl, status = 'publish' }) {
  const res = await axios.post(
    `${siteUrl}/wp-json/tgpub/v1/create-post`,
    { title, content, category_id: categoryId, image_url: imageUrl, status },
    { headers: getHeaders(apiKey), timeout: 30000 }
  );
  return res.data; // { success, post_id, post_url }
}

module.exports = { verifySite, getCategories, createPost };
