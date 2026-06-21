// ===== STATE =====
const DB_KEY = 'anistream_library';
const SOURCES_KEY = 'anistream_sources';
let library = [];
let sources = {};
let currentFilter = 'all';
let currentAnimeId = null;
let currentEpIdx = null;
let deferredInstallPrompt = null;
let activeLinkTarget = null;

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
  loadData();
  renderRecent();
  renderLibrary();
  updateSourceStatuses();
  setupInstallPrompt();
  setupSearch();

  // Register service worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
});

// ===== DATA =====
function loadData() {
  try {
    library = JSON.parse(localStorage.getItem(DB_KEY)) || [];
    sources = JSON.parse(localStorage.getItem(SOURCES_KEY)) || {};
  } catch {
    library = [];
    sources = {};
  }
}

function saveData() {
  localStorage.setItem(DB_KEY, JSON.stringify(library));
  localStorage.setItem(SOURCES_KEY, JSON.stringify(sources));
}

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ===== NAVIGATION =====
function showPage(name) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const page = document.getElementById('page-' + name);
  if (page) page.classList.add('active');
  window.scrollTo(0, 0);

  if (name === 'home') renderRecent();
  if (name === 'library') renderLibrary();
}

function toggleMenu() {
  const menu = document.getElementById('mobile-menu');
  menu.classList.toggle('hidden');
}

// ===== RENDER RECENT =====
function renderRecent() {
  const grid = document.getElementById('recent-grid');
  const empty = document.getElementById('recent-empty');
  const recent = [...library].sort((a, b) => b.addedAt - a.addedAt).slice(0, 12);
  if (!recent.length) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  grid.innerHTML = recent.map(a => animeCardHTML(a)).join('');
}

// ===== RENDER LIBRARY =====
function renderLibrary() {
  const grid = document.getElementById('library-grid');
  const empty = document.getElementById('library-empty');
  let filtered = library;
  if (currentFilter !== 'all') filtered = library.filter(a => a.status === currentFilter);
  filtered = [...filtered].sort((a, b) => b.addedAt - a.addedAt);
  if (!filtered.length) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  grid.innerHTML = filtered.map(a => animeCardHTML(a)).join('');
}

function filterLibrary(filter, btn) {
  currentFilter = filter;
  document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  renderLibrary();
}

// ===== ANIME CARD HTML =====
function animeCardHTML(anime) {
  const statusClass = `status-${anime.status}`;
  const cover = anime.cover
    ? `<img class="anime-card-cover" src="${escapeHtml(anime.cover)}" alt="${escapeHtml(anime.title)}" onerror="this.style.display='none';this.nextSibling.style.display='flex'" loading="lazy" /><div class="anime-card-cover-placeholder" style="display:none">📺</div>`
    : `<div class="anime-card-cover-placeholder">📺</div>`;
  return `<div class="anime-card" onclick="openDetail('${anime.id}')">
    ${cover}
    <div class="anime-card-body">
      <div class="anime-card-title">${escapeHtml(anime.title)}</div>
      <div class="anime-card-meta">
        <span class="anime-card-genre">${escapeHtml(anime.genre || '')}</span>
        <span class="status-dot ${statusClass}"></span>
      </div>
    </div>
  </div>`;
}

// ===== ADD ANIME =====
let episodeFields = [];

function showPage_add() {
  episodeFields = [];
  document.getElementById('episode-list').innerHTML = '';
  showPage('add');
}

function addEpisodeField(epNum = '', epUrl = '') {
  const idx = episodeFields.length;
  episodeFields.push({ num: epNum, url: epUrl });
  const div = document.createElement('div');
  div.className = 'episode-row';
  div.dataset.idx = idx;
  div.innerHTML = `
    <input type="number" placeholder="Ep #" value="${epNum}" min="1" data-field="num" oninput="updateEpField(${idx}, 'num', this.value)" />
    <input type="url" placeholder="Video/embed URL..." value="${epUrl}" data-field="url" oninput="updateEpField(${idx}, 'url', this.value)" />
    <button class="btn-remove-ep" onclick="removeEpField(${idx}, this.closest('.episode-row'))">✕</button>
  `;
  document.getElementById('episode-list').appendChild(div);
}

function updateEpField(idx, field, val) {
  if (episodeFields[idx]) episodeFields[idx][field] = val;
}

function removeEpField(idx, row) {
  episodeFields[idx] = null;
  row.remove();
}

function saveAnime(editId = null) {
  const title = document.getElementById('form-title').value.trim();
  if (!title) { showToast('Title is required!', 'error'); return; }

  const episodes = episodeFields
    .filter(e => e !== null)
    .filter(e => e.num || e.url)
    .map(e => ({ num: parseInt(e.num) || 0, url: e.url.trim() }))
    .sort((a, b) => a.num - b.num);

  const anime = {
    id: editId || genId(),
    title,
    cover: document.getElementById('form-cover').value.trim(),
    genre: document.getElementById('form-genre').value.trim(),
    status: document.getElementById('form-status').value,
    totalEps: parseInt(document.getElementById('form-total-eps').value) || 0,
    desc: document.getElementById('form-desc').value.trim(),
    episodes,
    addedAt: editId ? (library.find(a => a.id === editId)?.addedAt || Date.now()) : Date.now(),
    updatedAt: Date.now()
  };

  if (editId) {
    const idx = library.findIndex(a => a.id === editId);
    if (idx > -1) library[idx] = anime;
  } else {
    library.unshift(anime);
  }

  saveData();
  showToast(editId ? 'Anime updated!' : 'Anime added!', 'success');
  clearForm();
  showPage('library');
  renderLibrary();
}

function clearForm() {
  ['form-title','form-cover','form-genre','form-total-eps','form-desc'].forEach(id => {
    document.getElementById(id).value = '';
  });
  document.getElementById('form-status').value = 'watching';
  episodeFields = [];
  document.getElementById('episode-list').innerHTML = '';
}

// ===== DETAIL PAGE =====
function openDetail(id) {
  const anime = library.find(a => a.id === id);
  if (!anime) return;
  currentAnimeId = id;

  const totalEps = anime.totalEps || anime.episodes.length || 0;
  const epsToShow = totalEps > 0
    ? Array.from({ length: totalEps }, (_, i) => i + 1)
    : anime.episodes.map(e => e.num);

  const coverHTML = anime.cover
    ? `<div class="detail-cover"><img src="${escapeHtml(anime.cover)}" alt="${escapeHtml(anime.title)}" onerror="this.parentElement.outerHTML='<div class=detail-cover-placeholder>📺</div>'" /></div>`
    : `<div class="detail-cover-placeholder">📺</div>`;

  const statusLabels = { watching: '▶ Watching', completed: '✓ Completed', plan: '⏳ Plan to Watch' };
  const statusClass = { watching: 'accent', completed: '', plan: '' };

  const epBtns = epsToShow.map(epNum => {
    const ep = anime.episodes.find(e => e.num === epNum);
    const hasLink = ep && ep.url;
    return `<button class="ep-btn${hasLink ? '' : ' no-link'}" onclick="${hasLink ? `watchEp('${id}', ${epNum})` : ''}" title="${hasLink ? 'Watch Ep ' + epNum : 'No link added yet'}">Ep ${epNum}</button>`;
  }).join('');

  document.getElementById('detail-content').innerHTML = `
    <div class="detail-hero">
      ${coverHTML}
      <div class="detail-info">
        <h1>${escapeHtml(anime.title)}</h1>
        <div class="detail-meta">
          ${anime.genre ? `<span class="meta-tag">${escapeHtml(anime.genre)}</span>` : ''}
          ${totalEps ? `<span class="meta-tag">${totalEps} Episodes</span>` : ''}
          <span class="meta-tag ${statusClass[anime.status]}">${statusLabels[anime.status]}</span>
        </div>
        ${anime.desc ? `<p class="detail-desc">${escapeHtml(anime.desc)}</p>` : ''}
        <div class="detail-actions">
          ${anime.episodes.length > 0 ? `<button class="btn-primary" onclick="watchEp('${id}', ${anime.episodes[0].num})">▶ Play Ep ${anime.episodes[0].num}</button>` : ''}
          <button class="btn-edit" onclick="editAnime('${id}')">✏ Edit</button>
          <button class="btn-danger" onclick="deleteAnime('${id}')">🗑 Delete</button>
        </div>
      </div>
    </div>
    ${epsToShow.length > 0 ? `
    <div class="section">
      <h3 class="section-title">Episodes</h3>
      <div class="episodes-grid">${epBtns}</div>
    </div>` : '<p style="color:var(--text3);padding:20px 0">No episodes added yet. Edit this anime to add episode links.</p>'}
  `;

  showPage('detail');
}

// ===== EDIT ANIME =====
function editAnime(id) {
  const anime = library.find(a => a.id === id);
  if (!anime) return;

  document.getElementById('form-title').value = anime.title;
  document.getElementById('form-cover').value = anime.cover || '';
  document.getElementById('form-genre').value = anime.genre || '';
  document.getElementById('form-status').value = anime.status;
  document.getElementById('form-total-eps').value = anime.totalEps || '';
  document.getElementById('form-desc').value = anime.desc || '';

  episodeFields = [];
  document.getElementById('episode-list').innerHTML = '';
  (anime.episodes || []).forEach(ep => addEpisodeField(ep.num, ep.url));

  // Override save button temporarily
  const saveBtn = document.querySelector('.add-form-container .btn-primary');
  if (saveBtn) {
    saveBtn.textContent = 'Update Anime';
    saveBtn.onclick = () => saveAnime(id);
  }

  showPage('add');
}

// ===== DELETE ANIME =====
function deleteAnime(id) {
  if (!confirm('Delete this anime from your library?')) return;
  library = library.filter(a => a.id !== id);
  saveData();
  showToast('Anime removed.', 'success');
  showPage('library');
  renderLibrary();
}

// ===== WATCH PAGE =====
function watchEp(animeId, epNum) {
  const anime = library.find(a => a.id === animeId);
  if (!anime) return;
  const ep = anime.episodes.find(e => e.num === epNum);
  currentAnimeId = animeId;
  currentEpIdx = epNum;

  const allLinked = anime.episodes.filter(e => e.url);
  const currentIdx = allLinked.findIndex(e => e.num === epNum);
  const prev = allLinked[currentIdx - 1];
  const next = allLinked[currentIdx + 1];

  const playerHTML = ep && ep.url
    ? `<div class="watch-player-wrap"><iframe src="${getEmbedUrl(ep.url)}" allowfullscreen allow="autoplay; fullscreen" sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"></iframe></div>`
    : `<div class="watch-player-wrap"><div class="watch-player-placeholder"><span style="font-size:40px">🎬</span><p>No video link for this episode yet.</p><button class="btn-secondary" onclick="editAnime('${animeId}')">Add Link</button></div></div>`;

  document.getElementById('watch-content').innerHTML = `
    <div class="watch-header">
      <p><button class="link-btn" onclick="openDetail('${animeId}')" style="color:var(--text2)">← ${escapeHtml(anime.title)}</button></p>
      <h2>Episode ${epNum}</h2>
      <p>${escapeHtml(anime.title)} · ${anime.genre || ''}</p>
    </div>
    ${playerHTML}
    <div class="watch-ep-nav">
      ${prev ? `<button class="btn-secondary small" onclick="watchEp('${animeId}', ${prev.num})">← Ep ${prev.num}</button>` : ''}
      <button class="btn-ghost" onclick="openDetail('${animeId}')">All Episodes</button>
      ${next ? `<button class="btn-primary" onclick="watchEp('${animeId}', ${next.num})" style="padding:7px 18px;font-size:13px">Ep ${next.num} →</button>` : ''}
    </div>
  `;

  showPage('watch');
}

// Convert regular URLs to embed-friendly ones
function getEmbedUrl(url) {
  if (!url) return '';
  // YouTube
  const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1`;
  // Google Drive
  const gdMatch = url.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (gdMatch) return `https://drive.google.com/file/d/${gdMatch[1]}/preview`;
  // Already an embed or direct video link — return as-is
  return url;
}

// ===== SEARCH =====
function setupSearch() {
  const input = document.getElementById('search-input');
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') handleSearch();
  });
}

function handleSearch() {
  const query = document.getElementById('search-input').value.trim();
  if (!query) return;

  document.getElementById('search-query-label').textContent = `"${query}"`;

  // Local search
  const localResults = library.filter(a =>
    a.title.toLowerCase().includes(query.toLowerCase()) ||
    (a.genre || '').toLowerCase().includes(query.toLowerCase())
  );

  const localGrid = document.getElementById('search-local-results');
  const localEmpty = document.getElementById('search-local-empty');
  if (localResults.length) {
    localGrid.innerHTML = localResults.map(a => animeCardHTML(a)).join('');
    localEmpty.classList.add('hidden');
  } else {
    localGrid.innerHTML = '';
    localEmpty.classList.remove('hidden');
  }

  // External search links
  const extSection = document.getElementById('search-external-section');
  const extResults = document.getElementById('search-external-results');
  const extTag = document.getElementById('ext-source-tag');
  const linkedSources = Object.entries(sources).filter(([, s]) => s.url);

  if (linkedSources.length) {
    extSection.classList.remove('hidden');
    extTag.style.display = '';
    const q = encodeURIComponent(query);
    extResults.innerHTML = linkedSources.map(([name, s]) => {
      const searchUrl = buildSearchUrl(name, s.url, q);
      return `<div class="ext-result-card">
        <div class="ext-result-info">
          <div class="ext-result-title">Search "${escapeHtml(query)}" on ${escapeHtml(s.label || name)}</div>
          <div class="ext-result-source">${escapeHtml(s.url)}</div>
        </div>
        <button class="btn-open-ext" onclick="openExternalSearch('${escapeHtml(searchUrl)}')">Open 🔗</button>
      </div>`;
    }).join('');
  } else {
    extSection.classList.add('hidden');
    extTag.style.display = 'none';
  }

  showPage('search');
}

function buildSearchUrl(name, baseUrl, query) {
  const base = baseUrl.replace(/\/$/, '');
  // Common search URL patterns
  const patterns = {
    aniwatch: `${base}/search?keyword=${query}`,
    animesalt: `${base}/search?q=${query}`,
  };
  return patterns[name] || `${base}/search?q=${query}`;
}

function openExternalSearch(url) {
  window.open(url, '_blank', 'noopener');
}

// ===== SOURCE LINKING =====
function linkSource(name) {
  activeLinkTarget = name;
  const labels = { aniwatch: 'AniWatch', animesalt: 'AnimeSalt' };
  const defaults = { aniwatch: 'https://aniwatch.to', animesalt: 'https://animesalt.com' };
  document.getElementById('modal-title').textContent = `Link ${labels[name]}`;
  document.getElementById('modal-desc').textContent = `Enter the base URL for ${labels[name]}. This lets AniStream search through it.`;
  document.getElementById('modal-url-input').value = sources[name]?.url || defaults[name] || '';
  document.getElementById('modal-overlay').classList.remove('hidden');
}

function saveSourceLink() {
  const url = document.getElementById('modal-url-input').value.trim();
  if (!url) { showToast('Please enter a URL', 'error'); return; }
  if (!activeLinkTarget) return;
  const labels = { aniwatch: 'AniWatch', animesalt: 'AnimeSalt' };
  sources[activeLinkTarget] = { url, label: labels[activeLinkTarget] || activeLinkTarget };
  saveData();
  updateSourceStatuses();
  closeModal();
  showToast(`${labels[activeLinkTarget]} linked!`, 'success');
}

function openExternal(name) {
  if (sources[name]?.url) {
    window.open(sources[name].url, '_blank', 'noopener');
  } else {
    linkSource(name);
  }
}

function updateSourceStatuses() {
  ['aniwatch', 'animesalt'].forEach(name => {
    const el = document.getElementById(`${name}-status`);
    if (!el) return;
    if (sources[name]?.url) {
      el.textContent = '✓ Linked: ' + sources[name].url;
      el.className = 'source-status linked';
    } else {
      el.textContent = 'Not linked';
      el.className = 'source-status';
    }
  });
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
  activeLinkTarget = null;
}

document.getElementById('modal-overlay').addEventListener('click', e => {
  if (e.target === e.currentTarget) closeModal();
});

// ===== PWA INSTALL =====
function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const banner = document.getElementById('install-banner');
    if (banner) banner.classList.remove('hidden');
  });

  document.getElementById('install-btn')?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const result = await deferredInstallPrompt.userChoice;
    if (result.outcome === 'accepted') {
      showToast('AniStream installed!', 'success');
    }
    deferredInstallPrompt = null;
    document.getElementById('install-banner').classList.add('hidden');
  });

  document.getElementById('install-dismiss')?.addEventListener('click', () => {
    document.getElementById('install-banner').classList.add('hidden');
  });

  window.addEventListener('appinstalled', () => {
    document.getElementById('install-banner').classList.add('hidden');
    showToast('AniStream installed!', 'success');
  });
}

// ===== TOAST =====
let toastTimer;
function showToast(msg, type = '') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast ${type}`;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3000);
}

// ===== UTIL =====
function escapeHtml(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
