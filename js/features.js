/* 절로가 — 9대 핵심 기능 모듈 (PWA, 날씨/계절, 내비게이션, 완주증, 플래너, 템플스테이, 명상, i18n, 오디오 도슨트) */
(function (root) {
  'use strict';

  // ==========================================
  // 1. PWA & 오프라인 관리
  // ==========================================
  let deferredInstallPrompt = root.MJ_INSTALL_PROMPT || null;
  const PWA = {
    init: function () {
      if ('serviceWorker' in navigator) {
        // 버전을 붙여 등록한다 — CDN/브라우저가 예전 /sw.js 응답(HTML 등)을 물고 있어도
        // 새 배포에서는 반드시 새 스크립트를 받아 오게 한다. updateViaCache:'none' 도 같은 이유.
        const swVersion = (root.MJ_LOADER && root.MJ_LOADER.VERSION) || '';
        const swUrl = '/sw.js' + (swVersion ? '?v=' + encodeURIComponent(swVersion) : '');
        const registerServiceWorker = () => navigator.serviceWorker
          .register(swUrl, { updateViaCache: 'none' })
          .catch(err => {
            console.warn('[PWA] SW register skipped:', err);
          });
        if (document.readyState === 'complete') registerServiceWorker();
        else window.addEventListener('load', registerServiceWorker, { once: true });
      }

      const installBtn = document.getElementById('installBtn');
      const offlineBanner = document.getElementById('offlineBanner');

      // 오프라인 상태 감지
      function updateOnlineStatus() {
        if (offlineBanner) {
          offlineBanner.classList.toggle('hidden', navigator.onLine);
        }
      }
      window.addEventListener('online', updateOnlineStatus);
      window.addEventListener('offline', updateOnlineStatus);
      updateOnlineStatus();

      // PWA 설치 이벤트
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
      if (isStandalone) {
        if (installBtn) installBtn.classList.add('hidden');
        return;
      }

      if (deferredInstallPrompt && installBtn) installBtn.classList.remove('hidden');
      window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        deferredInstallPrompt = e;
        root.MJ_INSTALL_PROMPT = e;
        if (installBtn) installBtn.classList.remove('hidden');
      });

      window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        root.MJ_INSTALL_PROMPT = null;
        if (installBtn) installBtn.classList.add('hidden');
        if (root.MJ_TOAST) root.MJ_TOAST(I18N.t('pwa_installed'));
      });

      // iOS 기기 감지
      const isIOS = /iphone|ipad|ipod/.test(navigator.userAgent.toLowerCase());
      if (isIOS && !isStandalone && installBtn) {
        installBtn.classList.remove('hidden');
      }

      if (installBtn) {
        installBtn.addEventListener('click', () => {
          if (deferredInstallPrompt) {
            deferredInstallPrompt.prompt();
            deferredInstallPrompt.userChoice.then(choice => {
              if (choice.outcome === 'accepted') {
                deferredInstallPrompt = null;
                root.MJ_INSTALL_PROMPT = null;
                installBtn.classList.add('hidden');
              }
            });
          } else if (isIOS) {
            PWA.showIOSGuide();
          } else {
            if (root.MJ_TOAST) root.MJ_TOAST(I18N.t('pwa_browser_guide'));
          }
        });
      }
    },
    showIOSGuide: function () {
      const modal = document.getElementById('modal');
      if (!modal) return;
      modal.innerHTML = `
        <div class="sheet" style="text-align:center">
          <h2>📲 ${I18N.t('pwa_ios_title')}</h2>
          <p class="sub">${I18N.t('pwa_ios_desc')}</p>
          <div class="panel-plain" style="text-align:left;margin:12px 0;line-height:1.7">
            1. Safari 하단 툴바의 <b>공유 버튼 (네모 위 화살표)</b>을 누릅니다.<br>
            2. 화면을 아래로 스크롤하여 <b>'홈 화면에 추가'</b>를 선택합니다.<br>
            3. 우측 상단의 <b>'추가'</b>를 누르면 설치가 완료됩니다.
          </div>
          <button class="btn block" data-act="close">${I18N.t('close')}</button>
        </div>`;
      modal.classList.remove('hidden');
    }
  };

  // ==========================================
  // 2. 실시간 날씨 & 계절별 사찰 추천
  // ==========================================
  const WEATHER_CACHE = {};
  const SEASON_INFO = {
    spring: {
      name: '봄 (신록·벚꽃)',
      en: 'Spring (Cherry Blossoms & Fresh Greenery)',
      icon: '🌸',
      code: 'spring',
      months: [3, 4, 5],
      advice: '화사한 꽃길과 싱그러운 숲길을 걸으며 봄의 생명력을 느껴보세요.',
      templeIds: ['haeinsa', 'ssanggyesa', 'songgwangsa', 'seonamsa', 'magoksa', 'hwaeomsa']
    },
    summer: {
      name: '여름 (계곡·녹음 힐링)',
      en: 'Summer (Cool Valleys & Lush Forests)',
      icon: '🌿',
      code: 'summer',
      months: [6, 7, 8],
      advice: '시원한 계곡 물소리와 울창한 전나무숲에서 더위를 식히고 마음을 맑혀보세요.',
      templeIds: ['woljeongsa', 'sudeoksa', 'tongdosa', 'beopjusa', 'baegyangsa']
    },
    autumn: {
      name: '가을 (단풍·단아한 산사)',
      en: 'Autumn (Crimson Foliage & Serene Temples)',
      icon: '🍁',
      code: 'autumn',
      months: [9, 10, 11],
      advice: '붉게 물든 단풍과 노란 은행잎이 수놓는 고즈넉한 산사 경내를 천천히 포행하세요.',
      templeIds: ['bulguksa', 'baegyangsa', 'naesosa', 'buseoksa', 'magoksa', 'donghwasa']
    },
    winter: {
      name: '겨울 (설경·적멸보궁)',
      en: 'Winter (Snowscapes & Sacred Sanctuaries)',
      icon: '❄️',
      code: 'winter',
      months: [12, 1, 2],
      advice: '하얀 눈으로 덮인 적멸보궁과 고요한 산사에서 깊은 침묵과 사유를 누리세요.',
      templeIds: ['sangwonsa', 'jeongamsa', 'tongdosa', 'bongjeongsa', 'daeheungsa']
    }
  };

  const Weather = {
    getCurrentSeason: function () {
      const month = new Date().getMonth() + 1;
      for (const key of Object.keys(SEASON_INFO)) {
        if (SEASON_INFO[key].months.includes(month)) return SEASON_INFO[key];
      }
      return SEASON_INFO.autumn;
    },
    getWmoDescription: function (code) {
      if (code === 0) return { icon: '☀️', desc: '맑음', en: 'Clear' };
      if ([1, 2].includes(code)) return { icon: '🌤️', desc: '대체로 맑음', en: 'Partly Cloudy' };
      if (code === 3) return { icon: '☁️', desc: '흐림', en: 'Overcast' };
      if ([45, 48].includes(code)) return { icon: '🌫️', desc: '안개', en: 'Fog' };
      if ([51, 53, 55, 61, 63, 65].includes(code)) return { icon: '🌧️', desc: '비', en: 'Rain' };
      if ([71, 73, 75, 77, 85, 86].includes(code)) return { icon: '❄️', desc: '눈', en: 'Snow' };
      if ([80, 81, 82].includes(code)) return { icon: '🌦️', desc: '소나기', en: 'Showers' };
      if ([95, 96, 99].includes(code)) return { icon: '⛈️', desc: '뇌우', en: 'Thunderstorm' };
      return { icon: '⛅', desc: '구름조금', en: 'Scattered Clouds' };
    },
    fetchWeather: async function (lat, lng) {
      const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
      const now = Date.now();
      if (WEATHER_CACHE[key] && (now - WEATHER_CACHE[key].ts < 30 * 60 * 1000)) {
        return WEATHER_CACHE[key].data;
      }

      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code,wind_speed_10m&timezone=Asia%2FSeoul`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('weather fetch failed');
        const json = await res.json();
        const cur = json.current;
        const wmo = Weather.getWmoDescription(cur.weather_code);
        const data = {
          temp: Math.round(cur.temperature_2m),
          icon: wmo.icon,
          desc: wmo.desc,
          descEn: wmo.en,
          wind: cur.wind_speed_10m ? cur.wind_speed_10m.toFixed(1) : '1.5',
          advice: cur.temperature_2m < 10
            ? '산사는 평지보다 기온이 낮으니 보온 외투를 준비하세요.'
            : cur.temperature_2m > 26
            ? '수분을 충분히 섭취하고 모자를 챙겨 걸으세요.'
            : '포행과 산책하기에 온화하고 쾌적한 날씨입니다.'
        };
        WEATHER_CACHE[key] = { ts: now, data };
        return data;
      } catch (e) {
        // Fallback for offline or network block
        const month = new Date().getMonth() + 1;
        const temp = (month >= 6 && month <= 8) ? 24 : (month >= 12 || month <= 2) ? 1 : 16;
        return {
          temp,
          icon: '⛅',
          desc: '온화',
          descEn: 'Mild',
          wind: '1.8',
          advice: '산사 숲길은 도심보다 쌀쌀할 수 있으니 가벼운 겉옷을 챙기세요.'
        };
      }
    }
  };

  // ==========================================
  // 3. 내비게이션 & 길찾기 허브
  // ==========================================
  const Nav = {
    openModal: function (temple) {
      if (!temple) return;
      const modal = document.getElementById('modal');
      if (!modal) return;

      const kakaoUrl = `https://map.kakao.com/link/to/${encodeURIComponent(temple.name)},${temple.lat},${temple.lng}`;
      const naverUrl = `https://map.naver.com/v5/search/${encodeURIComponent(temple.name)}`;
      const tmapUrl = `https://tmap.life/`;
      const googleUrl = `https://www.google.com/maps/dir/?api=1&destination=${temple.lat},${temple.lng}`;

      modal.innerHTML = `
        <div class="sheet">
          <div class="row between">
            <h2 style="margin:0">🚗 ${I18N.t('nav_title')}</h2>
            <button class="btn ghost small" data-act="close">${I18N.t('close')}</button>
          </div>
          <p class="sub" style="margin:6px 0">${temple.name} (${temple.sido} ${temple.sgg}) 길찾기 앱을 선택하세요.</p>
          
          <div class="addr-box">
            <div>
              <div class="sub" style="font-size:.78em">${I18N.t('address')}</div>
              <div style="font-weight:600">${temple.addr}</div>
            </div>
            <button class="btn ghost small" data-act="copy-addr" data-addr="${temple.addr}">📋 ${I18N.t('copy')}</button>
          </div>

          <div class="nav-grid">
            <a class="nav-btn kakao" href="${kakaoUrl}" target="_blank" rel="noopener">
              <span>🟡</span> 카카오맵
            </a>
            <a class="nav-btn naver" href="${naverUrl}" target="_blank" rel="noopener">
              <span>🟢</span> 네이버 지도
            </a>
            <a class="nav-btn tmap" href="${tmapUrl}" target="_blank" rel="noopener">
              <span>🔴</span> 티맵 (TMAP)
            </a>
            <a class="nav-btn google" href="${googleUrl}" target="_blank" rel="noopener">
              <span>🔵</span> Google Maps
            </a>
          </div>

          <div class="panel-plain" style="margin-top:10px;font-size:.88em">
            <div>🅿️ <b>${I18N.t('parking')}</b>: ${temple.practical ? temple.practical.parking : '사찰 입구 주차장'}</div>
            <div style="margin-top:4px">🚌 <b>${I18N.t('transit')}</b>: ${temple.practical ? temple.practical.transit : '대중교통 안내 확인 필요'}</div>
          </div>
        </div>`;
      modal.classList.remove('hidden');
    }
  };

  // ==========================================
  // 4. 디지털 순례 완주증 & SNS 공유 카드
  // ==========================================
  const Certificate = {
    generateCanvas: function (pilgrimName, templeCount, beadsCount, missionTitles) {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 1120;
      const ctx = canvas.getContext('2d');

      // 배경 (은은한 전통 한지색)
      const grad = ctx.createLinearGradient(0, 0, 800, 1120);
      grad.addColorStop(0, '#fbf8f1');
      grad.addColorStop(1, '#f2e9d8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 800, 1120);

      // 외곽선 (전통 이중 테두리)
      ctx.strokeStyle = '#b5643c';
      ctx.lineWidth = 6;
      ctx.strokeRect(30, 30, 740, 1060);

      ctx.strokeStyle = '#c9a24a';
      ctx.lineWidth = 2;
      ctx.strokeRect(42, 42, 716, 1036);

      // 모서리 장식
      function drawCorner(x, y) {
        ctx.fillStyle = '#b5643c';
        ctx.beginPath();
        ctx.arc(x, y, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c9a24a';
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      drawCorner(42, 42);
      drawCorner(758, 42);
      drawCorner(42, 1078);
      drawCorner(758, 1078);

      // 은은한 중앙 연꽃 배경 문양 (워터마크)
      ctx.save();
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = '#b5643c';
      ctx.beginPath();
      ctx.arc(400, 560, 220, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 상단 머리말
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7a6f62';
      ctx.font = 'bold 20px serif';
      ctx.fillText('마 음 정 사   ·   절 로 가 자 ~ 춘 학 아 ~', 400, 110);

      // 발급 번호
      const year = new Date().getFullYear();
      const serial = `MJ-${year}-${String(templeCount).padStart(3, '0')}${String(beadsCount).padStart(3, '0')}`;
      ctx.font = '14px sans-serif';
      ctx.fillStyle = '#9c8e7c';
      ctx.fillText(`제 ${serial} 호`, 400, 140);

      // 제목: 사찰 순례 완주증
      ctx.fillStyle = '#2f2a24';
      ctx.font = 'bold 46px "Noto Serif CJK KR", serif';
      ctx.fillText('사 찰 순 례 완 주 증', 400, 220);

      // 부제
      ctx.fillStyle = '#b5643c';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('PILGRIMAGE COMPLETION CERTIFICATE', 400, 260);

      // 가로 구분선
      ctx.strokeStyle = '#e6dccb';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(120, 290);
      ctx.lineTo(680, 290);
      ctx.stroke();

      // 순례자 성명
      ctx.fillStyle = '#2f2a24';
      ctx.font = 'bold 26px "Noto Serif CJK KR", serif';
      ctx.fillText(`순  례  자  :   ${pilgrimName || '마음여행자'}`, 400, 360);

      // 순례 성취 요약 박스
      ctx.fillStyle = '#fffdfa';
      ctx.strokeStyle = '#d9c9b0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(140, 410, 520, 130, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2f2a24';
      ctx.font = 'bold 22px serif';
      ctx.fillText(`순례 사찰 ${templeCount}곳  ·  108 염주 ${beadsCount}알 달성`, 400, 460);

      ctx.fillStyle = '#7a6f62';
      ctx.font = '16px sans-serif';
      const mText = missionTitles && missionTitles.length
        ? `완주 미션 : ${missionTitles.slice(0, 3).join(', ')}${missionTitles.length > 3 ? ' 외' : ''}`
        : '전국 전통사찰 성지 순례 정진';
      ctx.fillText(mText, 400, 500);

      // 본문 선언문
      ctx.fillStyle = '#3a342c';
      ctx.font = '20px "Noto Serif CJK KR", serif';
      const lines = [
        '위 사람은 삼천리 금수강산의 유서 깊은 사찰을 순례하며,',
        '자연 속에서 지친 마음을 맑히고 전통 문화유산을',
        '소중히 기리며 성실하게 정진하였기에',
        '이 완주증을 드립니다.'
      ];
      lines.forEach((l, i) => {
        ctx.fillText(l, 400, 600 + i * 42);
      });

      // 발급 일자
      const d = new Date();
      const dateStr = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
      ctx.font = 'bold 20px serif';
      ctx.fillStyle = '#2f2a24';
      ctx.fillText(dateStr, 400, 830);

      // 발행처 명칭
      ctx.font = 'bold 17px "Noto Serif CJK KR", serif';
      ctx.fillStyle = '#2f2a24';
      ctx.fillText('절로가', 335, 910);

      // 직인 (전통 붉은 사각 도장)
      ctx.save();
      ctx.translate(500, 895);
      ctx.rotate(-0.06);
      ctx.fillStyle = '#b5643c';
      ctx.fillRect(-38, -38, 76, 76);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.strokeRect(-34, -34, 68, 68);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 16px "Noto Serif CJK KR", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('절로가', 0, -10);
      ctx.fillText('순례', 0, 12);
      ctx.restore();

      // 하단 각주
      ctx.fillStyle = '#9c8e7c';
      ctx.font = '13px sans-serif';
      ctx.fillText('본 인증서는 기기 내 사찰 방문 인증 기록을 기반으로 발급되었습니다.', 400, 1020);

      return canvas;
    },
    openModal: function (pilgrimName, templeCount, beadsCount, missionTitles) {
      const modal = document.getElementById('modal');
      if (!modal) return;

      const canvas = Certificate.generateCanvas(pilgrimName, templeCount, beadsCount, missionTitles);
      const dataUrl = canvas.toDataURL('image/png');

      modal.innerHTML = `
        <div class="sheet" style="text-align:center">
          <div class="row between">
            <h2 style="margin:0">📜 ${I18N.t('cert_title')}</h2>
            <button class="btn ghost small" data-act="close">${I18N.t('close')}</button>
          </div>
          <p class="sub" style="margin:6px 0">${I18N.t('cert_desc')}</p>

          <div class="row" style="margin:8px 0;justify-content:center">
            <input type="text" id="certPilgrimInput" value="${pilgrimName || '마음여행자'}" placeholder="순례자 성명" style="max-width:200px;text-align:center">
            <button class="btn small" id="certUpdateBtn">이름 변경</button>
          </div>

          <div class="cert-preview">
            <img id="certImg" src="${dataUrl}" alt="순례 완주증" style="width:100%;display:block">
          </div>

          <div class="grid2" style="margin-top:12px">
            <a class="btn" id="certDownloadBtn" href="${dataUrl}" download="사찰순례완주증_${yearString()}.png">📥 ${I18N.t('cert_download')}</a>
            <button class="btn ghost" id="certShareBtn">📤 ${I18N.t('cert_share')}</button>
          </div>
          <button class="btn ghost small block" style="margin-top:8px" onclick="window.print()">🖨️ ${I18N.t('print')}</button>
        </div>`;
      modal.classList.remove('hidden');

      const updateBtn = document.getElementById('certUpdateBtn');
      if (updateBtn) {
        updateBtn.addEventListener('click', () => {
          const inp = document.getElementById('certPilgrimInput');
          const name = (inp ? inp.value : '').trim() || '마음여행자';
          const newCanvas = Certificate.generateCanvas(name, templeCount, beadsCount, missionTitles);
          const newUrl = newCanvas.toDataURL('image/png');
          const img = document.getElementById('certImg');
          const dl = document.getElementById('certDownloadBtn');
          if (img) img.src = newUrl;
          if (dl) dl.href = newUrl;
          if (root.MJ_TOAST) root.MJ_TOAST('이름이 반영된 새 완주증을 생성했어요 🪷');
        });
      }

      const shareBtn = document.getElementById('certShareBtn');
      if (shareBtn) {
        shareBtn.addEventListener('click', async () => {
          if (navigator.share) {
            try {
              canvas.toBlob(async blob => {
                const file = new File([blob], 'pilgrimage-cert.png', { type: 'image/png' });
                await navigator.share({
                  title: '절로가 사찰 순례 완주증',
                  text: `전국 사찰 ${templeCount}곳을 순례하고 절로가 완주증을 받았습니다! 🪷`,
                  files: [file]
                });
              });
            } catch (err) {
              copyCertLink();
            }
          } else {
            copyCertLink();
          }
        });
      }
    }
  };

  function yearString() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }

  function copyCertLink() {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      if (root.MJ_TOAST) root.MJ_TOAST('공유 링크가 클립보드에 복사되었어요 📋');
    }
  }

  // ==========================================
  // 5. 템플스테이 안내 & 예약 링크
  // ==========================================
  const Templestay = {
    getBookingUrl: function (templeName) {
      return `https://www.templestay.com/select-temple?search=${encodeURIComponent(templeName || '')}`;
    },
    openModal: function (temple) {
      if (!temple) return;
      const modal = document.getElementById('modal');
      if (!modal) return;

      const bookUrl = Templestay.getBookingUrl(temple.name);
      modal.innerHTML = `
        <div class="sheet">
          <div class="row between">
            <h2 style="margin:0">🎋 ${temple.name} ${I18N.t('templestay_title')}</h2>
            <button class="btn ghost small" data-act="close">${I18N.t('close')}</button>
          </div>
          <p class="sub" style="margin:6px 0">한국불교문화사업단 공식 템플스테이 안내</p>

          <div class="card templestay-hero" style="margin:10px 0">
            <div class="row between">
              <span class="templestay-tag">공식 템플스테이</span>
              <span class="sub">${temple.sido} ${temple.sgg}</span>
            </div>
            <h3 style="margin:8px 0 4px">${temple.name} 산사 힐링 체험</h3>
            <p class="sub" style="margin:0">일상의 쉼표, 나를 위한 특별한 하룻밤</p>
            <a class="btn block" style="text-align:center;text-decoration:none;margin-top:12px" href="${bookUrl}" target="_blank" rel="noopener">
              🎋 공식 예약 페이지 바로가기 (templestay.com) ↗
            </a>
          </div>

          <h3>주요 프로그램 유형</h3>
          <div style="display:flex;flex-direction:column;gap:8px">
            <div class="panel-plain">
              <b>🧘‍♀️ 휴식형 (Rest)</b>
              <p class="sub" style="margin:2px 0 0">새벽예불과 공양 외의 시간은 숲길 산책, 명상, 독서 등 자유롭게 쉬어가는 일정</p>
            </div>
            <div class="panel-plain">
              <b>📿 체험형 (Experience)</b>
              <p class="sub" style="margin:2px 0 0">108배 염주 만들기, 스님과의 차담, 타종 체험, 숲길 포행 등 사찰 문화 체험</p>
            </div>
            <div class="panel-plain">
              <b>🍵 당일형 (One-day)</b>
              <p class="sub" style="margin:2px 0 0">숙박 없이 2~3시간 동안 사찰 안내, 다도 체험, 명상을 경험하는 프로그램</p>
            </div>
          </div>

          <h3 style="margin-top:14px">준비물 및 주의사항</h3>
          <ul style="padding-left:18px;margin:4px 0;font-size:.9em;line-height:1.6">
            <li>편안한 양말과 운동화 (수련복 조끼·바지는 사찰에서 지급)</li>
            <li>개인 세면도구 (칫솔, 수건 등) 및 개인 텀블러</li>
            <li>밤낮 일교차에 대비한 겉옷</li>
            <li>경내 소등 시간(보통 21:00~22:00) 준수 및 정숙</li>
          </ul>
        </div>`;
      modal.classList.remove('hidden');
    }
  };

  // ==========================================
  // 6. 명상 타이머 & Web Audio 사찰 소음 신시사이저
  // ==========================================
  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  const Synth = {
    // 사찰 범종 (Brahma Bell) — 100% Web Audio 합성 (풍부한 저음 배음과 긴 여운)
    playBell: function (freq = 164) {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const partials = [
        { f: freq * 1.0, g: 0.8, d: 6.0 },
        { f: freq * 1.98, g: 0.45, d: 4.5 },
        { f: freq * 2.44, g: 0.35, d: 3.8 },
        { f: freq * 3.12, g: 0.2, d: 2.8 },
        { f: freq * 4.25, g: 0.1, d: 2.0 }
      ];

      partials.forEach(p => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.f, now);

        gain.gain.setValueAtTime(p.g, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + p.d);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + p.d);
      });
    },

    // 목탁 소리 (Moktak) — 짧은 과도음과 울림
    playMoktak: function () {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(840, now);
      filter.Q.setValueAtTime(6, now);

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.12);

      gain.gain.setValueAtTime(0.9, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.15);
    },

    // 산사 풍경 소리 (Wind Chime) — 맑고 은은한 청동 풍경
    playChime: function () {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = [1420, 1680, 2120, 2540, 2860];
      const count = 2 + Math.floor(Math.random() * 2);

      for (let i = 0; i < count; i++) {
        const t = now + i * 0.12 + Math.random() * 0.05;
        const note = notes[Math.floor(Math.random() * notes.length)];
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(note, t);

        gain.gain.setValueAtTime(0.25, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(t);
        osc.stop(t + 2.9);
      }
    },

    // 계곡 물소리 / 대나무 숲 바람 (연속 재생용 노이즈 버퍼)
    streamNode: null,
    startStream: function () {
      const ctx = getAudioCtx();
      if (!ctx || Synth.streamNode) return;
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      // Pink/Brownian noise for flowing water
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99 * b0 + white * 0.05;
        b1 = 0.96 * b1 + white * 0.1;
        b2 = 0.86 * b2 + white * 0.25;
        data[i] = (b0 + b1 + b2) * 0.25;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(550, ctx.currentTime);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.18, ctx.currentTime);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      noise.start();
      Synth.streamNode = { noise, gain };
    },
    stopStream: function () {
      if (Synth.streamNode) {
        try {
          Synth.streamNode.noise.stop();
          Synth.streamNode.noise.disconnect();
        } catch (e) {}
        Synth.streamNode = null;
      }
    }
  };

  // 명상 타이머 상태
  let medInterval = null;
  let medSecondsLeft = 300;
  let medTotalSeconds = 300;
  let medRunning = false;
  let medSound = 'chime'; // 'chime', 'bell', 'moktak', 'stream', 'silent'

  const Meditation = {
    openModal: function () {
      const modal = document.getElementById('modal');
      if (!modal) return;

      modal.innerHTML = `
        <div class="sheet meditation-box">
          <div class="row between">
            <h2 style="margin:0">🧘 ${I18N.t('meditation_title')}</h2>
            <button class="btn ghost small" data-act="med-close">${I18N.t('close')}</button>
          </div>
          <p class="sub" style="margin:4px 0">${I18N.t('meditation_sub')}</p>

          <div class="sound-selector">
            <button class="sound-btn ${medTotalSeconds === 180 ? 'on' : ''}" data-med-min="3">3분 (호흡)</button>
            <button class="sound-btn ${medTotalSeconds === 300 ? 'on' : ''}" data-med-min="5">5분 (마음정리)</button>
            <button class="sound-btn ${medTotalSeconds === 600 ? 'on' : ''}" data-med-min="10">10분 (정좌명상)</button>
          </div>

          <div class="breath-circle" id="breathCircle">
            <div id="breathText">준비</div>
          </div>

          <div class="timer-digits" id="timerDigits">${fmtTime(medSecondsLeft)}</div>

          <div class="sound-selector" style="margin-top:6px">
            <button class="sound-btn ${medSound === 'chime' ? 'on' : ''}" data-med-sound="chime">🎐 풍경소리</button>
            <button class="sound-btn ${medSound === 'stream' ? 'on' : ''}" data-med-sound="stream">🌊 계곡물소리</button>
            <button class="sound-btn ${medSound === 'moktak' ? 'on' : ''}" data-med-sound="moktak">🪵 목탁소리</button>
            <button class="sound-btn ${medSound === 'bell' ? 'on' : ''}" data-med-sound="bell">🔔 사찰범종</button>
            <button class="sound-btn ${medSound === 'silent' ? 'on' : ''}" data-med-sound="silent">🤫 고요(침묵)</button>
          </div>

          <div class="grid2" style="margin-top:14px">
            <button class="btn ghost" id="medResetBtn">초기화</button>
            <button class="btn" id="medToggleBtn">${medRunning ? '일시정지' : '명상 시작'}</button>
          </div>
        </div>`;
      modal.classList.remove('hidden');

      Meditation.bindControls();
    },

    bindControls: function () {
      const toggleBtn = document.getElementById('medToggleBtn');
      const resetBtn = document.getElementById('medResetBtn');
      const circle = document.getElementById('breathCircle');
      const text = document.getElementById('breathText');
      const digits = document.getElementById('timerDigits');

      document.querySelectorAll('[data-med-min]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (medRunning) Meditation.stop();
          const min = +btn.dataset.medMin;
          medTotalSeconds = min * 60;
          medSecondsLeft = medTotalSeconds;
          document.querySelectorAll('[data-med-min]').forEach(b => b.classList.toggle('on', b === btn));
          if (digits) digits.textContent = fmtTime(medSecondsLeft);
        });
      });

      document.querySelectorAll('[data-med-sound]').forEach(btn => {
        btn.addEventListener('click', () => {
          medSound = btn.dataset.medSound;
          document.querySelectorAll('[data-med-sound]').forEach(b => b.classList.toggle('on', b === btn));
          // 미리듣기
          if (medSound === 'bell') Synth.playBell();
          else if (medSound === 'moktak') Synth.playMoktak();
          else if (medSound === 'chime') Synth.playChime();
        });
      });

      if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
          if (medRunning) {
            Meditation.pause();
          } else {
            Meditation.start();
          }
        });
      }

      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          Meditation.stop();
          medSecondsLeft = medTotalSeconds;
          if (digits) digits.textContent = fmtTime(medSecondsLeft);
          if (text) text.textContent = '준비';
          if (circle) circle.className = 'breath-circle';
        });
      }

      document.querySelectorAll('[data-act="med-close"]').forEach(btn => {
        btn.addEventListener('click', () => {
          Meditation.pause();
          Synth.stopStream();
          const modal = document.getElementById('modal');
          if (modal) modal.classList.add('hidden');
        });
      });
    },

    start: function () {
      medRunning = true;
      const toggleBtn = document.getElementById('medToggleBtn');
      if (toggleBtn) toggleBtn.textContent = '일시정지';

      // 시작 알림 종
      Synth.playBell(150);

      if (medSound === 'stream') {
        Synth.startStream();
      }

      let breathPhase = 0; // 0: inhale, 1: hold, 2: exhale, 3: rest
      const circle = document.getElementById('breathCircle');
      const text = document.getElementById('breathText');
      const digits = document.getElementById('timerDigits');

      clearInterval(medInterval);
      medInterval = setInterval(() => {
        medSecondsLeft--;
        if (digits) digits.textContent = fmtTime(medSecondsLeft);

        // 호흡 가이드 4-4-4-4
        const mod = (medTotalSeconds - medSecondsLeft) % 16;
        if (mod < 4) {
          if (text) text.textContent = '들이쉬고 (들숨)';
          if (circle) circle.className = 'breath-circle inhale';
        } else if (mod < 8) {
          if (text) text.textContent = '머물고 (고요)';
          if (circle) circle.className = 'breath-circle';
        } else if (mod < 12) {
          if (text) text.textContent = '내쉬고 (날숨)';
          if (circle) circle.className = 'breath-circle exhale';
        } else {
          if (text) text.textContent = '비우고 (쉼)';
          if (circle) circle.className = 'breath-circle';
        }

        // 풍경/목탁 간헐적 효과음
        if (medSound === 'chime' && medSecondsLeft % 30 === 0) Synth.playChime();
        if (medSound === 'moktak' && medSecondsLeft % 10 === 0) Synth.playMoktak();

        if (medSecondsLeft <= 0) {
          Meditation.complete();
        }
      }, 1000);
    },

    pause: function () {
      medRunning = false;
      clearInterval(medInterval);
      Synth.stopStream();
      const toggleBtn = document.getElementById('medToggleBtn');
      if (toggleBtn) toggleBtn.textContent = '계속하기';
    },

    stop: function () {
      medRunning = false;
      clearInterval(medInterval);
      Synth.stopStream();
      const toggleBtn = document.getElementById('medToggleBtn');
      if (toggleBtn) toggleBtn.textContent = '명상 시작';
    },

    complete: function () {
      Meditation.stop();
      Synth.playBell(164);
      setTimeout(() => Synth.playBell(164), 2200);

      const circle = document.getElementById('breathCircle');
      const text = document.getElementById('breathText');
      if (text) text.textContent = '회향 🙏';
      if (circle) circle.className = 'breath-circle';

      if (root.MJ_TOAST) root.MJ_TOAST('명상을 무사히 마쳤습니다. 마음이 한결 평온해지셨길 바랍니다 🙏');
    }
  };

  function fmtTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  // ==========================================
  // 7. 다국어 지원 (i18n: KO / EN)
  // ==========================================
  const I18N_STORAGE_KEY = 'maeumjeongwon.lang';
  let curLang = localStorage.getItem(I18N_STORAGE_KEY) || 'ko';

  const DICTIONARY = {
    ko: {
      app_title: '절로가',
      nav_home: '홈',
      nav_explore: '사찰찾기',
      nav_map: '지도',
      nav_missions: '순례',
      nav_journal: '수첩',
      nav_planner: '계획',
      nav_store: '상점',
      nav_board: '게시판',
      nav_plus: '플러스',
      nav_more: '전체메뉴',
      close: '닫기',
      copy: '복사',
      address: '소재지',
      parking: '주차 안내',
      transit: '대중교통',
      admission: '관람료',
      hours: '개방 시간',
      nav_title: '길찾기 및 내비게이션',
      cert_title: '디지털 순례 완주증',
      cert_desc: '나의 순례 발자취를 담은 고품격 디지털 완주 인증서입니다.',
      cert_download: '이미지로 저장 (PNG)',
      cert_share: 'SNS 공유하기',
      print: '인쇄 / PDF 저장',
      templestay_title: '템플스테이 안내',
      meditation_title: '마음 쉼터 & 명상 타이머',
      meditation_sub: '사찰의 소리와 함께 숨을 고르고 지친 마음을 맑혀보세요.',
      pwa_installed: '절로가 앱이 설치되었습니다 📲',
      pwa_browser_guide: '브라우저 메뉴에서 "홈 화면에 추가"를 선택해 설치하세요.',
      pwa_ios_title: 'iPhone / iPad 앱 설치 안내',
      pwa_ios_desc: '홈 화면에 추가하시면 앱처럼 편리하게 이용하실 수 있습니다.'
    },
    en: {
      app_title: 'Jeoroga : Jeorogaja~Chunhaga~',
      nav_home: 'Home',
      nav_explore: 'Explore',
      nav_map: 'Map',
      nav_missions: 'Pilgrimage',
      nav_journal: 'Journal',
      nav_planner: 'Plan',
      nav_store: 'Shop',
      nav_board: 'Board',
      nav_plus: 'Plus',
      nav_more: 'Menu',
      close: 'Close',
      copy: 'Copy',
      address: 'Address',
      parking: 'Parking',
      transit: 'Public Transit',
      admission: 'Admission',
      hours: 'Opening Hours',
      nav_title: 'Navigation & Directions',
      cert_title: 'Pilgrimage Completion Certificate',
      cert_desc: 'Official digital pilgrimage certificate recording your sacred journey.',
      cert_download: 'Download Image (PNG)',
      cert_share: 'Share on SNS',
      print: 'Print / Save PDF',
      templestay_title: 'Templestay Information',
      meditation_title: 'Mindfulness & Meditation Timer',
      meditation_sub: 'Breathe with serene temple ambient sounds and restore peace.',
      pwa_installed: 'Jeoroga app installed! 📲',
      pwa_browser_guide: 'Tap browser menu and select "Add to Home Screen".',
      pwa_ios_title: 'Install on iOS Safari',
      pwa_ios_desc: 'Add to Home screen for full offline and standalone experience.'
    }
  };

  const I18N = {
    getLang: () => curLang,
    setLang: function (l) {
      curLang = l === 'en' ? 'en' : 'ko';
      try { localStorage.setItem(I18N_STORAGE_KEY, curLang); } catch (e) {}
      I18N.apply();
    },
    toggleLang: function () {
      I18N.setLang(curLang === 'ko' ? 'en' : 'ko');
    },
    t: function (key) {
      return (DICTIONARY[curLang] && DICTIONARY[curLang][key]) || (DICTIONARY.ko[key]) || key;
    },
    apply: function () {
      const btn = document.getElementById('langToggle');
      if (btn) btn.textContent = curLang === 'ko' ? 'EN' : 'KO';

      /* 탭 라벨 갱신 — 순서(index)가 아니라 주소로 고른다.
         하단 바가 다섯 칸으로 바뀌어도, 데스크톱 레일에 항목이 더 있어도 라벨이 어긋나지 않는다. */
      const TAB_KEYS = {
        '#/home': 'nav_home', '#/explore': 'nav_explore', '#/map': 'nav_map',
        '#/missions': 'nav_missions', '#/journal': 'nav_journal', '#/planner': 'nav_planner',
        '#/store': 'nav_store', '#/board': 'nav_board', '#/plus': 'nav_plus'
      };
      document.querySelectorAll('.tabbar a').forEach(tab => {
        const key = TAB_KEYS[tab.getAttribute('href')];
        const lbl = tab.querySelector('.tab-label');
        if (key && lbl) lbl.textContent = I18N.t(key);
      });
      const moreLbl = document.querySelector('.tabbar .tab-more .tab-label');
      if (moreLbl) moreLbl.textContent = I18N.t('nav_more');
    }
  };

  // ==========================================
  // 8. 오디오 도슨트 (Web Speech API)
  // ==========================================
  let synthUtterance = null;
  let audioPlaying = false;
  let audioSpeed = 1.0;

  const Docent = {
    play: function (title, text) {
      if (!('speechSynthesis' in window)) {
        if (root.MJ_TOAST) root.MJ_TOAST('이 브라우저는 오디오 음성 읽기를 지원하지 않습니다.');
        return;
      }

      window.speechSynthesis.cancel();

      const bar = document.getElementById('audioBar');
      if (bar) {
        bar.innerHTML = `
          <div class="audio-info">
            <div class="audio-title">🎧 ${title}</div>
            <div class="audio-sub">오디오 가이드 해설 진행 중</div>
          </div>
          <div class="audio-controls">
            <button class="audio-btn" id="audioSpeedBtn">${audioSpeed}x</button>
            <button class="audio-btn play" id="audioPlayPauseBtn">⏸️</button>
            <button class="audio-btn" id="audioStopBtn">⏹️</button>
          </div>`;
        bar.classList.remove('hidden');

        document.getElementById('audioPlayPauseBtn').addEventListener('click', () => {
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
            document.getElementById('audioPlayPauseBtn').textContent = '⏸️';
          } else if (window.speechSynthesis.speaking) {
            window.speechSynthesis.pause();
            document.getElementById('audioPlayPauseBtn').textContent = '▶️';
          }
        });

        document.getElementById('audioStopBtn').addEventListener('click', () => {
          Docent.stop();
        });

        document.getElementById('audioSpeedBtn').addEventListener('click', () => {
          audioSpeed = audioSpeed === 1.0 ? 1.2 : audioSpeed === 1.2 ? 0.8 : 1.0;
          document.getElementById('audioSpeedBtn').textContent = `${audioSpeed}x`;
          Docent.play(title, text);
        });
      }

      const u = new SpeechSynthesisUtterance(text);
      u.lang = curLang === 'en' ? 'en-US' : 'ko-KR';
      u.rate = audioSpeed;
      u.onend = () => {
        Docent.stop();
      };
      u.onerror = () => {
        Docent.stop();
      };

      synthUtterance = u;
      audioPlaying = true;
      window.speechSynthesis.speak(u);
      if (root.MJ_TOAST) root.MJ_TOAST(`🎧 「${title}」 오디오 해설을 시작합니다.`);
    },

    stop: function () {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      audioPlaying = false;
      const bar = document.getElementById('audioBar');
      if (bar) bar.classList.add('hidden');
    },

    // 2인 대화형 오디오 브리핑 (Audio Overview 스타일)
    openAudioOverview: async function (temple, isPlusFlag) {
      const modal = document.getElementById('modal');
      if (!modal || !temple) return;
      try { if (root.MJ_LOADER && root.MJ_LOADER.ensure) root.MJ_LOADER.ensure(['sagye']).catch(() => {}); } catch (e) {}
      const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const plusOn = !!(isPlusFlag || (root.MJ_STORE && root.MJ_STORE.plus && root.MJ_STORE.plus()));

      modal.innerHTML = `<div class="sheet sagye-sheet"><div class="row between"><div><span class="tag ok">Audio Overview</span><h2 style="margin:6px 0 0">${esc(temple.name)} 2인 대화 브리핑</h2></div><button class="btn ghost small" data-act="close">닫기</button></div><p class="sub">안내자 도윤 · 여행자 서연의 대본을 준비하고 있어요…</p></div>`;
      modal.classList.remove('hidden');
      document.body.classList.add('modal-open');

      let data = null;
      let guard = null;
      try {
        try { if (root.MJ_ENSURE_SESSION) await root.MJ_ENSURE_SESSION(); } catch (e) {}
        const ep = ((root.MJ_CONFIG && root.MJ_CONFIG.apiBase) || '') + '/api/ai/docent';
        const headers = Object.assign({ 'Content-Type': 'application/json' }, root.MJ_AI_HEADERS ? root.MJ_AI_HEADERS() : {});
        const res = await fetch(ep, { method: 'POST', headers, body: JSON.stringify({ templeId: temple.id }) });
        if (res.ok) data = await res.json();
        else if (res.status === 401 || res.status === 429) {
          let b = null;
          try { b = await res.json(); } catch (e) {}
          guard = { status: res.status, message: (b && b.message) || '' };
        }
      } catch (_) {}

      if (guard) {
        const gmsg = guard.message || (guard.status === 401 ? '로그인 후 오디오 브리핑을 이용할 수 있어요.' : '오늘의 AI 이용 한도를 모두 사용했어요.');
        modal.innerHTML = `<div class="sheet sagye-sheet"><div class="row between"><div><span class="tag ok">2인 대화 오디오 브리핑</span><h2 style="margin:6px 0 0">${esc(temple.name)}</h2></div><button class="btn ghost small" data-act="close">닫기</button></div><p class="sub" style="margin-top:8px">${esc(gmsg)}</p>${guard.status === 401 ? '<a class="btn small" href="#/account/login" data-act="close">로그인하기</a>' : '<a class="btn small ghost" href="#/plus" data-act="close">플러스 혜택 보기</a>'}</div>`;
        return;
      }

      if (!data || !Array.isArray(data.turns) || !data.turns.length) {
        const p = temple.practical || {};
        data = {
          title: `${temple.name} 2인 대화 오디오 브리핑`,
          summary: `${temple.name}의 창건 배경, 문화재, 전해지는 이야기와 방문 팁을 두 화자의 대화로 정리했어요.`,
          turns: [
            { speaker: '해설가 도윤', role: 'host', text: `안녕하세요, ${temple.sido} ${temple.sgg} ${temple.mountain || ''}에 자리한 ${temple.name} 오디오 브리핑입니다.` },
            { speaker: '여행자 서연', role: 'guest', text: `${temple.name}에 가기 전에 꼭 보고 올 만한 점이 궁금해요.` },
            { speaker: '해설가 도윤', role: 'host', text: `${temple.founded || '오랜 세월을 품은 도량'}으로 전해지며, ${(temple.treasures || []).slice(0, 2).join(', ') || '고즈넉한 전각'}이 대표적입니다.` },
            { speaker: '여행자 서연', role: 'guest', text: `이곳에 전해지는 이야기도 들려주시겠어요?` },
            { speaker: '해설가 도윤', role: 'host', text: temple.legend ? `‘${temple.legend.title}’이라는 전해지는 이야기가 있어요. ${temple.legend.text}` : `${temple.tip || '일주문을 지나 조용히 걸어 보시는 걸 권해요.'}` },
            { speaker: '해설가 도윤', role: 'host', text: `개방시간은 ‘${p.hours || '확인 필요'}’, 주차는 ‘${p.parking || '확인 필요'}’입니다. 합장 반배로 조용히 참배해 보세요.` }
          ],
          disclaimer: '전설·풍수 이야기는 전해지는 이야기이며 효험을 보장하지 않습니다.'
        };
      }

      const FREE_TURNS = 2;
      const playableCount = plusOn ? data.turns.length : Math.min(FREE_TURNS, data.turns.length);
      let idx = 0;
      let playing = false;

      function renderSheet() {
        modal.innerHTML = `<div class="sheet sagye-sheet docent-sheet">
          <div class="row between" style="align-items:flex-start">
            <div><span class="tag ok">2인 대화 오디오 브리핑</span><h2 style="margin:6px 0 0">${esc(data.title || temple.name)}</h2></div>
            <button class="btn ghost small" id="docentCloseBtn" data-act="close">닫기</button>
          </div>
          <p class="sub" style="margin:6px 0 0">${esc(data.summary || '')}</p>
          <div class="docent-turns" id="docentTurnList">
            ${data.turns.map((t, i) => {
              const locked = !plusOn && i >= FREE_TURNS;
              return `<div class="docent-turn${i === idx ? ' active' : ''}${locked ? ' locked' : ''}" data-turn="${i}">
                <div class="docent-speaker ${t.role === 'guest' ? 'guest' : ''}">${esc(t.speaker)}</div>
                <div>${locked ? '플러스에서 이어 듣기 · ' : ''}${esc(t.text)}</div>
              </div>`;
            }).join('')}
          </div>
          <div class="row wrap" style="gap:8px;justify-content:space-between;align-items:center">
            <div class="row" style="gap:6px">
              <button type="button" class="btn ghost small" id="docentPrevBtn">◀ 이전</button>
              <button type="button" class="btn small" id="docentPlayBtn">${playing ? '⏹ 정지' : '▶ 대화 듣기'}</button>
              <button type="button" class="btn ghost small" id="docentNextBtn">다음 ▶</button>
              <button type="button" class="btn ghost small" id="docentSpeedBtn">${audioSpeed}x</button>
            </div>
            ${!plusOn && data.turns.length > FREE_TURNS ? `<a class="btn small" href="#/plus" data-act="close">플러스 전체 듣기</a>` : ''}
          </div>
          <p class="sub" style="font-size:.78em;margin:8px 0 0">${esc(data.disclaimer || '')}${!plusOn ? ' · 무료 미리보기는 처음 2턴까지 들을 수 있어요.' : ''}</p>
        </div>`;

        const listEl = document.getElementById('docentTurnList');
        if (listEl) {
          listEl.querySelectorAll('.docent-turn:not(.locked)').forEach(el => {
            el.addEventListener('click', () => {
              idx = Number(el.getAttribute('data-turn')) || 0;
              speakCurrent(true);
            });
          });
        }
        document.getElementById('docentPlayBtn')?.addEventListener('click', () => {
          if (playing) stopDialogue();
          else speakCurrent(true);
        });
        document.getElementById('docentPrevBtn')?.addEventListener('click', () => {
          idx = Math.max(0, idx - 1);
          speakCurrent(playing);
        });
        document.getElementById('docentNextBtn')?.addEventListener('click', () => {
          idx = Math.min(playableCount - 1, idx + 1);
          speakCurrent(playing);
        });
        document.getElementById('docentSpeedBtn')?.addEventListener('click', () => {
          audioSpeed = audioSpeed === 1.0 ? 1.2 : audioSpeed === 1.2 ? 0.8 : 1.0;
          if (playing) speakCurrent(true);
          else renderSheet();
        });
        document.getElementById('docentCloseBtn')?.addEventListener('click', stopDialogue);
      }

      function stopDialogue() {
        playing = false;
        Docent.stop();
        renderSheet();
      }

      function speakCurrent(autoPlay) {
        if (!autoPlay) { renderSheet(); return; }
        if (!('speechSynthesis' in window)) {
          if (root.MJ_TOAST) root.MJ_TOAST('이 브라우저는 음성 합성을 지원하지 않아 대본으로 읽어 보세요.');
          return;
        }
        window.speechSynthesis.cancel();
        if (idx >= playableCount) { playing = false; renderSheet(); return; }
        const turn = data.turns[idx];
        const u = new SpeechSynthesisUtterance(turn.text);
        u.lang = 'ko-KR';
        u.rate = audioSpeed;
        u.pitch = turn.role === 'guest' ? 1.12 : 0.94;
        playing = true;
        u.onend = () => {
          if (!playing) return;
          if (idx + 1 < playableCount) {
            idx += 1;
            speakCurrent(true);
          } else {
            playing = false;
            renderSheet();
          }
        };
        u.onerror = () => { playing = false; renderSheet(); };
        renderSheet();
        window.speechSynthesis.speak(u);
      }

      renderSheet();
    }
  };

  // ==========================================
  // 10. Google AI Pro 마음·풍수·기도 맞춤 상담 & 도슨트
  // ==========================================
  const AICounsel = {
    getConfig: function () {
      const cfg = root.MJ_CONFIG || {};
      return {
        tier: cfg.aiTier || 'Google AI Pro',
        model: cfg.aiModel || 'gemini-4-argon',
        fallbackModel: cfg.aiFallbackModel || 'gemini-3.8-flash',
        endpoint: (cfg.apiBase || '') + (cfg.aiEndpoint || '/api/ai/counsel')
      };
    },

    ask: async function (payload) {
      const cfg = AICounsel.getConfig();
      try { if (root.MJ_ENSURE_SESSION) await root.MJ_ENSURE_SESSION(); } catch (e) {}
      const headers = Object.assign({ 'Content-Type': 'application/json' }, root.MJ_AI_HEADERS ? root.MJ_AI_HEADERS() : {});
      const res = await fetch(cfg.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload || {})
      });
      if (!res.ok) {
        let body = null;
        try { body = await res.json(); } catch (e) {}
        const err = new Error((body && body.message) || (res.status === 401 ? '로그인 후 AI 상담을 이용할 수 있어요.' : 'AI 응답을 불러오지 못했습니다.'));
        err.status = res.status;
        err.code = (body && body.error) || '';
        throw err;
      }
      return res.json();
    },

    /* 사경첩(寫經帖) — 질문 한 번이 '한 장'이 된다. 답은 붓글씨처럼 한 글자씩 앉는다.
     * 화면을 카드 더미가 아니라 '넘겨 읽는 첩'으로 바꾼 이유:
     *   · 상담은 한 번에 끝나지 않는다. 앞의 질문과 답이 위에 남아 있어야 '결'이 보인다
     *   · 붉은색은 인장(보내기) 하나에만 쓴다 — 사경지의 격자도 같은 색이지만 9% 로 옅다
     * 대비·손끝 크기는 ⑯ 규칙을 그대로 따른다 (인장 72px · 칩 44+4px · 시트 하단 고정). */
    openModal: function (opts = {}) {
      const modal = document.getElementById('modal');
      if (!modal) return;
      /* 사경첩 조각(css/sagye.css)은 첫 화면 예산 때문에 지연 자산이다 — 시트를 그리기 전에 요청만 걸어 둔다.
         받지 못하면(배포 CSS 유실·차단) 시트가 맨몸으로 뜬다. 그때를 위해 최소 테마를 인라인으로 얹는
         '로컬 복구 번들'을 둔다 — 격자·인장·여백이 무너지지 않으면 상담은 계속된다 (SCR-AUTH-002 예외 1의 사경판). */
      function applyFallbackTheme() {
        const sheet = modal.querySelector('.sagye-sheet');
        if (!sheet) return;
        const F = { paper: '#FAF7F2', ink: '#1A1A1A', jusa: '#B71C1C', onJusa: '#FFFDF9', line: '#E4DFD2', sub: '#6E6759' };  // 한지 에디토리얼 팔레트
        sheet.style.background = F.paper; sheet.style.color = F.ink;
        sheet.style.padding = '18px 16px'; sheet.style.borderRadius = '24px 24px 0 0';
        const paperEl = sheet.querySelector('.sagye-paper');
        if (paperEl) {
          paperEl.style.borderRadius = '16px';
          paperEl.style.border = '1px solid ' + F.line;
          paperEl.style.padding = '16px';
          paperEl.style.backgroundImage = 'linear-gradient(90deg, rgba(183,28,28,.09) 1px, transparent 1px), linear-gradient(0deg, rgba(183,28,28,.09) 1px, transparent 1px)';
          paperEl.style.backgroundSize = '32px 32px';
        }
        const seal = sheet.querySelector('.seal-send');
        if (seal) {
          seal.style.background = F.jusa; seal.style.color = F.onJusa;
          seal.style.width = '72px'; seal.style.height = '72px'; seal.style.borderRadius = '8px'; seal.style.border = '0';
        }
        const foot = sheet.querySelector('.sagye-foot');
        if (foot) { foot.style.background = F.paper; foot.style.borderTop = '1px solid ' + F.line; foot.style.paddingTop = '12px'; }
        const ta = sheet.querySelector('#aiPromptInput');
        if (ta) { ta.style.color = F.ink; ta.style.border = '1px solid ' + F.line; ta.style.borderRadius = '12px'; ta.style.background = '#FFFDF9'; }
        sheet.setAttribute('data-fallback-theme', '1');
      }
      try {
        const loading = root.MJ_LOADER && root.MJ_LOADER.ensure ? root.MJ_LOADER.ensure(['sagye']) : null;
        if (loading && typeof loading.catch === 'function') loading.catch(applyFallbackTheme);
      } catch (e) { /* 로더가 없으면 아래 시간 점검이 맡는다 */ }
      setTimeout(function () {
        try { if (!document.querySelector('link[href*="css/sagye.css"]')) applyFallbackTheme(); } catch (e) {}
      }, 1500);
      const cfg = AICounsel.getConfig();
      const temple = opts.temple || null;
      const presetMood = opts.mood || '';
      const defaultPrompt = temple
        ? `${temple.name}(${temple.mountain})의 기운과 역사에 맞춰 오늘 어떤 마음으로 참배하고 걸으면 좋을지 안내해 주세요.`
        : '요즘 마음이 복잡하고 지쳐 있어요. 조용히 걷기 좋은 사찰과 마음 다스리는 법을 추천해 주세요.';

      const quickChips = [
        '마음이 복잡하고 쉬고 싶어요',
        '가족 건강과 평안을 기원해요',
        '새로운 시작·시험·승진 기운',
        '바다와 일출이 보이는 사찰',
        '단풍·숲길이 아름다운 천년고찰'
      ];
      const stampDate = `${new Date().getFullYear()}.${new Date().getMonth() + 1}.${new Date().getDate()}`;
      const hanja = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

      modal.innerHTML = `
        <div class="sheet sagye-sheet">
          <div class="row between" style="align-items:flex-start">
            <div>
              <span class="tag ok">${cfg.tier} · 노트북 도슨트</span>
              <h2 style="margin:6px 0 0">마음 사경</h2>
            </div>
            <button class="btn ghost small" data-act="close">닫기</button>
          </div>
          <p class="sub" style="margin:6px 0 2px">${temple ? `<b>${temple.name}</b>의 전통·풍수·기도 이야기에 견주어 안내합니다.` : '지금 마음이나 소원을 한 줄 적으면, 검증된 도량 자료와 경전 구절을 출처와 함께 앉혀 드립니다.'}</p>
          <div class="sagye-scope" role="group" aria-label="참고 소스 범위">
            <button type="button" class="chip" id="scopeAllBtn" aria-pressed="${!temple}">전체 도량 자료</button>
            ${temple ? `<button type="button" class="chip" id="scopeTempleBtn" aria-pressed="true">${temple.name} 집중</button>` : ''}
            <button type="button" class="chip" id="scopeNotesBtn" aria-pressed="false">내 수첩 포함(옵트인)</button>
          </div>
          <div class="sagye-quick">
            ${quickChips.map(q => `<button type="button" class="chip ai-quick-chip" data-q="${q}">${q}</button>`).join('')}
          </div>
          <div class="sagye">
            <div class="sagye-paper" id="sagyePaper" aria-label="사경 상담 기록"></div>
          </div>
          <div class="sagye-foot">
            <div class="sagye-compose">
              <span class="sagye-inputwrap">
                <textarea id="aiPromptInput" rows="2" aria-label="나의 마음·질문" placeholder="지금 마음이나 찾고 싶은 사찰 분위기를 적어 주세요">${defaultPrompt}</textarea>
                <button type="button" class="sagye-clear" id="sagyeClear" aria-label="입력한 내용 지우기" hidden>×</button>
              </span>
              <button type="button" class="seal-send" id="aiCounselSubmitBtn" aria-label="상담 보내기"><b>印</b><span>보내기</span></button>
            </div>
            <p class="sagye-hint">이 기기에만 남아요 · 이름·연락처는 적지 마세요</p>
          </div>
        </div>`;

      modal.classList.remove('hidden');
      document.body.classList.add('modal-open');

      const input = document.getElementById('aiPromptInput');
      const clearBtn = document.getElementById('sagyeClear');
      const submitBtn = document.getElementById('aiCounselSubmitBtn');
      const paper = document.getElementById('sagyePaper');
      const scopeAllBtn = document.getElementById('scopeAllBtn');
      const scopeTempleBtn = document.getElementById('scopeTempleBtn');
      const scopeNotesBtn = document.getElementById('scopeNotesBtn');
      let turn = 0;
      let focusTempleId = temple ? temple.id : '';
      let includeNotes = false;
      const chatHistory = [];

      if (scopeAllBtn) {
        scopeAllBtn.addEventListener('click', () => {
          focusTempleId = '';
          scopeAllBtn.setAttribute('aria-pressed', 'true');
          if (scopeTempleBtn) scopeTempleBtn.setAttribute('aria-pressed', 'false');
        });
      }
      if (scopeTempleBtn && temple) {
        scopeTempleBtn.addEventListener('click', () => {
          focusTempleId = temple.id;
          scopeTempleBtn.setAttribute('aria-pressed', 'true');
          if (scopeAllBtn) scopeAllBtn.setAttribute('aria-pressed', 'false');
        });
      }
      if (scopeNotesBtn) {
        scopeNotesBtn.addEventListener('click', () => {
          includeNotes = !includeNotes;
          scopeNotesBtn.setAttribute('aria-pressed', String(includeNotes));
          if (includeNotes && root.MJ_TOAST) root.MJ_TOAST('내 사찰 수첩 최근 메모를 함께 참고해요(연락처·이메일 자동 제외).');
        });
      }

      const reduced = (() => {
        try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
        catch (e) { return false; }
      })();

      // 입력칸은 내용만큼 자란다 (최대 높이는 CSS 가 잡는다) — 두 줄에서 시작해 문장이 길어지면 늘어난다
      function autoGrow() {
        if (!input) return;
        input.style.height = 'auto';
        input.style.height = Math.min(input.scrollHeight, Math.round((window.innerHeight || 640) * 0.38)) + 'px';
        if (clearBtn) clearBtn.hidden = !input.value;
      }
      if (input) {
        input.addEventListener('input', autoGrow);
        autoGrow();
        input.addEventListener('keydown', e => {
          // 데스크톱: Enter 로 보내고 Shift+Enter 로 줄바꿈. 모바일은 줄바꿈 우선(가상 키보드)
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.innerWidth >= 720) { e.preventDefault(); runQuery(); }
        });
      }
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          if (!input) return;
          input.value = '';
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus(); autoGrow();
        });
      }
      modal.querySelectorAll('.ai-quick-chip').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!input) return;
          input.value = btn.getAttribute('data-q') || '';
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
        });
      });

      // 붓글씨 타이핑 — 한 글자씩. 움직임을 줄인 사용자에게는 곧바로 완성된 글이 앉는다.
      function typeInto(el, text, done) {
        if (!el) { if (done) done(); return; }
        const full = String(text || '');
        if (reduced || !full) { el.textContent = full; if (done) done(); return; }
        el.textContent = '';
        el.classList.add('sagye-typing');
        el.setAttribute('aria-busy', 'true');
        let i = 0;
        const step = Math.max(1, Math.round(full.length / 90));   // 너무 길어도 2초 안쪽
        clearInterval(el._typeT);
        el._typeT = setInterval(() => {
          i += step;
          el.textContent = full.slice(0, i);
          if (i >= full.length) {
            clearInterval(el._typeT);
            el.classList.remove('sagye-typing');
            el.setAttribute('aria-busy', 'false');
            if (done) done();
          }
        }, 20);
      }

      function newTurn(question) {
        turn += 1;
        const el = document.createElement('div');
        el.className = 'sagye-turn';
        el.innerHTML = `
          <div class="sagye-turn-head"><b>第 ${hanja[(turn - 1) % hanja.length] || turn} 問</b><span>${stampDate}</span></div>
          <p class="sagye-q"></p>
          <div class="sagye-a" aria-busy="true"></div>`;
        el.querySelector('.sagye-q').textContent = question;
        if (paper) paper.appendChild(el);
        return el;
      }

      /* 답을 한 장에 앉히는 일 — 재시도로 다시 그릴 때도 같은 함수를 쓴다. */
      function renderAnswer(ans, data, prompt) {
        const verse = data.verse || { text: '마음이 청정하면 곧 불국토가 청정하다.', source: '유마경' };
        const recs = Array.isArray(data.recommendations) ? data.recommendations : [];
        const practice = Array.isArray(data.practice) ? data.practice : [];
        ans.innerHTML = '';
        ans.setAttribute('aria-busy', 'true');
        const empathy = document.createElement('p');
        empathy.setAttribute('aria-live', 'polite');
        ans.appendChild(empathy);

        typeInto(empathy, data.empathy || '', function () {
          // 실제 Gemini 호출이 아니라 준비된 안내로 답했을 때는 그 사실을 한 줄로 밝힌다(모델명을 내세우지 않는다).
          if (data.mode === 'curated') {
            const note = document.createElement('p');
            note.className = 'sub';
            note.style.margin = '4px 0 0';
            note.textContent = '지금은 AI 연결 전이라, 준비된 사찰·경전 안내로 답했어요.';
            ans.appendChild(note);
          }

          // 근거 출처 인용 배지 (노트북 그라운딩)
          const cites = Array.isArray(data.citations) ? data.citations : [];
          if (cites.length || data.needsVerification) {
            const citeWrap = document.createElement('div');
            citeWrap.className = 'sagye-cites';
            cites.forEach(c => {
              const a = document.createElement('a');
              a.className = 'sagye-cite';
              if (c.url && /^https?:\/\//.test(c.url)) {
                a.href = c.url;
                a.target = '_blank';
                a.rel = 'noopener';
                a.textContent = `📎 ${c.label} ↗`;
              } else {
                a.href = c.target || '#/explore';
                a.setAttribute('data-act', 'close');
                a.textContent = `📎 ${c.label}`;
              }
              citeWrap.appendChild(a);
            });
            if (data.needsVerification) {
              const vb = document.createElement('span');
              vb.className = 'sagye-verify';
              vb.textContent = '세부 실용정보 확인 필요';
              citeWrap.appendChild(vb);
            }
            ans.appendChild(citeWrap);
          }

          // 구절은 답이 다 앉은 뒤에 — 한 장이 완성되는 순서를 지킨다
          const verseBox = document.createElement('div');
          verseBox.className = 'sagye-verse';
          verseBox.innerHTML = `<span class="lbl">오늘의 경전 구절 · ${verse.source || ''}</span><p>“${verse.text || ''}”</p>`;
          ans.appendChild(verseBox);

          if (recs.length) {
            const h = document.createElement('div');
            h.className = 'sagye-answer-h';
            h.textContent = '이 마음에 걸을 곳';
            ans.appendChild(h);
            const list = document.createElement('div');
            recs.forEach(r => {
              const a = document.createElement('a');
              a.className = 'sagye-pick';
              a.href = `#/temple/${r.id}`;
              a.setAttribute('data-act', 'close');
              a.innerHTML = `<b>${r.name}</b> <span class="sub">${r.sido || ''} ${r.sgg || ''} · ${r.mountain || ''}</span>
                <span class="sub">${r.reason || ''}</span>`;
              list.appendChild(a);
            });
            ans.appendChild(list);
          }

          if (practice.length) {
            const h = document.createElement('div');
            h.className = 'sagye-answer-h';
            h.textContent = '참배 · 명상 3단계';
            ans.appendChild(h);
            const ol = document.createElement('ol');
            practice.forEach(step => { const li = document.createElement('li'); li.textContent = step; ol.appendChild(li); });
            ans.appendChild(ol);
          }

          const foot = document.createElement('div');
          foot.className = 'row between';
          foot.innerHTML = `<button class="btn ghost small" id="aiCounselListenBtn">음성으로 듣기</button>
            <span class="sub" style="font-size:.78em;flex:1 1 auto;text-align:right">${data.disclaimer || ''}</span>`;
          ans.appendChild(foot);
          const listenBtn = foot.querySelector('#aiCounselListenBtn');
          if (listenBtn) {
            listenBtn.addEventListener('click', () => {
              const speechText = [data.empathy, `오늘의 경전 구절, ${verse.source}. ${verse.text}.`, ...practice]
                .filter(Boolean).join(' ');
              Docent.play('마음 사경 안내', speechText);
            });
          }

          // 멀티턴 대화 이어 묻기 칩
          const followUps = Array.isArray(data.followUps) ? data.followUps : [];
          if (followUps.length) {
            const fh = document.createElement('div');
            fh.className = 'sagye-answer-h';
            fh.textContent = '이어서 물어보기';
            ans.appendChild(fh);
            const fWrap = document.createElement('div');
            fWrap.className = 'sagye-followups';
            followUps.forEach(fq => {
              const fb = document.createElement('button');
              fb.type = 'button';
              fb.className = 'sagye-follow';
              fb.textContent = fq;
              fb.addEventListener('click', () => {
                if (!input) return;
                input.value = fq;
                autoGrow();
                runQuery();
              });
              fWrap.appendChild(fb);
            });
            ans.appendChild(fWrap);
          }

          chatHistory.push({ role: 'user', text: prompt });
          chatHistory.push({ role: 'assistant', text: data.empathy || '' });
          if (chatHistory.length > 8) chatHistory.splice(0, chatHistory.length - 8);

          ans.setAttribute('aria-busy', 'false');

          // 리포트의 씨앗 — 이 기기 안에만 남는다 (서버로 보내지 않는다).
          // 기록 저장소는 지연 모듈(report.js)에 있다. 아직 없으면 큐에 넣어 두고, 모듈이 오면 비운다.
          try {
            const rec = { prompt, mood: presetMood || (opts.mood || ''), templeId: temple ? temple.id : '', verse: verse.source || '' };
            if (root.MJ_COUNSEL && root.MJ_COUNSEL.add) root.MJ_COUNSEL.add(rec);
            else (root.MJ_COUNSEL_QUEUE = root.MJ_COUNSEL_QUEUE || []).push(rec);
          } catch (e) {}
        });
      }

      /* 연결이 흐려질 때 — 3번까지 다시 붙어 본다. 그래도 안 되면 '유실 지점'을 숨기지 않고
         안내 문장 + 인라인 재시도 버튼을 남긴다 (SCR-MAIN-001 예외 1). */
      const RETRY_MAX = 3;
      async function askWithRetry(payload, onAttempt) {
        let lastErr = null;
        for (let i = 1; i <= RETRY_MAX; i++) {
          try { return await AICounsel.ask(payload); }
          catch (err) {
            lastErr = err;
            // 인증(401)·일일 한도(429)는 다시 보내도 같은 답이다 — 재시도하지 않고 바로 안내한다
            if (err && (err.status === 401 || err.status === 429)) break;
            if (onAttempt) onAttempt(i);
            if (i < RETRY_MAX) await new Promise(r => setTimeout(r, 300 * i));
          }
        }
        throw lastErr || new Error('연결 실패');
      }

      async function runQuery(again) {
        const reuseTurn = again && again.turn ? again.turn : null;
        const prompt = (input && input.value.trim()) || defaultPrompt;
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute('aria-busy', 'true');
        }
        const el = reuseTurn || newTurn(prompt);
        const ans = el.querySelector('.sagye-a');
        ans.innerHTML = '';
        ans.setAttribute('aria-busy', 'true');
        const pending = document.createElement('p');
        pending.className = 'sagye-typing';
        pending.textContent = '붓을 적시고 있습니다…';
        ans.appendChild(pending);
        // 영리한 스켈레톤: 회색 상자 대신 '구절·실천·사찰'이 앉을 자리를 파형으로 보여 준다
        const skel = document.createElement('div');
        skel.className = 'sagye-skel';
        skel.setAttribute('aria-hidden', 'true');
        skel.innerHTML = '<i></i><i></i><i></i>';
        ans.appendChild(skel);
        if (paper) {
          try { paper.scrollIntoView({ block: 'end', behavior: reduced ? 'auto' : 'smooth' }); } catch (e) {}
        }

        try {
          const storeNotes = (includeNotes && root.MJ_STORE && root.MJ_STORE.journal) ? root.MJ_STORE.journal() : [];
          const data = await askWithRetry(
            {
              prompt,
              mood: presetMood,
              templeId: focusTempleId || undefined,
              history: chatHistory.slice(-6),
              includeNotes,
              notes: storeNotes
            },
            function (attempt) {
              pending.textContent = attempt === 1 ? '붓을 적시고 있습니다…' : `다시 붓을 고르는 중… (${attempt}/${RETRY_MAX})`;
            }
          );
          renderAnswer(ans, data, prompt);
        } catch (err) {
          const gstatus = err && err.status;
          if (gstatus === 401 || gstatus === 429) {
            // 로그인 필요·일일 한도 초과 — 재시도 없이 안내와 다음 행선지만 남긴다
            const gmsg = (err && err.message) || (gstatus === 401 ? '로그인 후 AI 상담을 이용할 수 있어요.' : '오늘의 AI 이용 한도를 모두 사용했어요.');
            ans.innerHTML = `<p class="sagye-lost">${esc(gmsg)}</p>`;
            const link = document.createElement('a');
            link.className = 'btn small' + (gstatus === 401 ? '' : ' ghost');
            link.href = gstatus === 401 ? '#/account/login' : '#/plus';
            link.setAttribute('data-act', 'close');
            link.textContent = gstatus === 401 ? '로그인하기' : '플러스 혜택 보기';
            ans.appendChild(link);
            ans.setAttribute('aria-busy', 'false');
          } else {
            // 유실된 자리를 감추지 않는다 — 안내 + 같은 장에서 이어 쓰는 버튼
            ans.innerHTML = '<p class="sagye-lost">…(정원의 연결이 흐려져 잠시 후 이어집니다)</p>';
            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.className = 'btn ghost small';
            retryBtn.textContent = '다시 이어 쓰기';
            retryBtn.addEventListener('click', function () {
              retryBtn.disabled = true;
              runQuery({ turn: el });
            });
            ans.appendChild(retryBtn);
            ans.setAttribute('aria-busy', 'false');
          }
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.setAttribute('aria-busy', 'false');
          }
        }
      }

      /* 빈 입력으로 전송하면 조용히 실패하지 않는다 — 입력칸 테두리가 주사색으로 두 번 점멸하고 포커스는 그대로 (SCR-MAIN-001 예외 2) */
      function alertInput() {
        const wrap = modal.querySelector('.sagye-inputwrap');
        if (wrap) {
          wrap.classList.remove('is-alert');
          void wrap.offsetWidth;                    // 같은 애니메이션을 다시 켜려면 리플로 한 번
          wrap.classList.add('is-alert');
          setTimeout(() => { try { wrap.classList.remove('is-alert'); } catch (e) {} }, 1000);
        }
        if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
        if (root.MJ_TOAST) root.MJ_TOAST('마음을 한 줄 적어 주세요');
      }
      if (input) input.addEventListener('input', () => { try { input.removeAttribute('aria-invalid'); } catch (e) {} });

      if (submitBtn) submitBtn.addEventListener('click', function () {
        if (input && !input.value.trim()) { alertInput(); return; }
        // 인장을 찍는 손맛 — 짧은 진동 + 도장이 눌렸다 튀어 오르는 모션 (지원 기기에서만)
        try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {}
        try {
          submitBtn.classList.remove('is-stamped');
          void submitBtn.offsetWidth;
          submitBtn.classList.add('is-stamped');
          submitBtn.addEventListener('animationend', function () { submitBtn.classList.remove('is-stamped'); }, { once: true });
        } catch (e) {}
        runQuery();
      });
      runQuery();
    }

  };

  // ==========================================
  // 11. 노트북 스튜디오: 사찰 마인드맵 & 방문 전 3분 FAQ 브리핑
  // ==========================================
  const NotebookStudio = {
    buildStudyData: function (temple) {
      const p = (temple && temple.practical) || {};
      const val = x => (x && String(x).trim()) ? String(x).trim() : '확인 필요';
      const branches = [
        {
          id: 'origin',
          label: '창건·연혁',
          x: 78, y: 46,
          body: `${temple.founded || '확인 필요'}${(temple.timeline && temple.timeline.length) ? ' — ' + temple.timeline.map(([y, d]) => `${y}: ${d}`).slice(0, 3).join(' / ') : ''}`
        },
        {
          id: 'heritage',
          label: '문화재·포인트',
          x: 242, y: 46,
          body: `${(temple.treasures && temple.treasures.length) ? temple.treasures.join(', ') : '대표 문화재 확인 필요'}${(temple.viewpoints && temple.viewpoints.length) ? ' · 관람 포인트: ' + temple.viewpoints.join(' / ') : ''}`
        },
        {
          id: 'legend',
          label: '전해지는 이야기',
          x: 78, y: 174,
          body: temple.legend ? `「${temple.legend.title}」 — ${temple.legend.text} (전해지는 이야기이며 사실·효험 보장 아님)` : '전해지는 이야기는 아직 수록 전입니다.'
        },
        {
          id: 'visit',
          label: '방문 준비',
          x: 242, y: 174,
          body: `개방 ${val(p.hours)} · 입장료 ${val(p.fee)} · 주차 ${val(p.parking)} · 교통 ${val(p.transit)}`
        }
      ];

      const faqs = [
        { q: '가기 전에 꼭 확인할 방문 정보는 무엇인가요?', a: `개방시간은 「${val(p.hours)}」, 입장료는 「${val(p.fee)}」, 주차는 「${val(p.parking)}」, 대중교통은 「${val(p.transit)}」입니다. 변동될 수 있으니 출발 전 확인해 주세요.` },
        { q: '경내에서 꼭 둘러볼 문화재·관람 포인트는요?', a: `${(temple.treasures && temple.treasures.length) ? temple.treasures.join(', ') : '사찰 전각과 경내 숲길'}. ${temple.tip || ''}` },
        { q: '이 사찰에 전해지는 이야기나 기도·풍수 전승이 있나요?', a: `${temple.legend ? `「${temple.legend.title}」: ${temple.legend.text}` : '수록된 설화는 없어요.'}${temple.prayer ? ` 기도 전승: ${temple.prayer.target}.` : ''} (모든 전승은 전해지는 이야기이며 효험을 보장하지 않아요.)` },
        { q: '참배할 때 지켜야 할 기본 예절은 무엇인가요?', a: '법당 정면 어간문은 피하고 옆문으로 드나들며, 합장 반배로 조용히 인사하고 예불·수행 중에는 큰 소리와 촬영을 삼가 주세요.' }
      ];
      return { branches, faqs };
    },

    openTempleStudy: function (temple) {
      const modal = document.getElementById('modal');
      if (!modal || !temple) return;
      try { if (root.MJ_LOADER && root.MJ_LOADER.ensure) root.MJ_LOADER.ensure(['sagye']).catch(() => {}); } catch (e) {}
      const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const { branches, faqs } = NotebookStudio.buildStudyData(temple);
      let activeId = branches[0].id;

      function renderStudy() {
        const active = branches.find(b => b.id === activeId) || branches[0];
        modal.innerHTML = `<div class="sheet sagye-sheet">
          <div class="row between" style="align-items:flex-start">
            <div><span class="tag ok">노트북 스터디</span><h2 style="margin:6px 0 0">${esc(temple.name)} 마인드맵 & 3분 브리핑</h2></div>
            <button class="btn ghost small" data-act="close">닫기</button>
          </div>
          <p class="sub" style="margin:6px 0 8px">가지를 누르면 사찰의 연혁·문화재·전해지는 이야기·방문 정보를 한눈에 볼 수 있어요.</p>
          <svg class="study-svg" viewBox="0 0 320 220" role="img" aria-label="${esc(temple.name)} 구조 마인드맵">
            ${branches.map(b => `<line x1="160" y1="110" x2="${b.x}" y2="${b.y}" stroke="currentColor" stroke-opacity=".28" stroke-width="1.5"/>`).join('')}
            <g>
              <rect x="108" y="92" width="104" height="36" rx="18" fill="var(--pine)" />
              <text x="160" y="114" fill="var(--on-pine)" font-size="12" font-weight="700" text-anchor="middle">${esc(temple.name)}</text>
            </g>
            ${branches.map(b => `<g class="study-node${b.id === activeId ? ' active' : ''}" data-node="${b.id}">
              <rect x="${b.x - 54}" y="${b.y - 18}" width="108" height="36" rx="10" />
              <text x="${b.x}" y="${b.y + 4}">${esc(b.label)}</text>
            </g>`).join('')}
          </svg>
          <div class="nb-summary" id="studyNodeDetail">
            <b>${esc(active.label)}</b>
            <p style="margin:4px 0 0">${esc(active.body)}</p>
          </div>
          <h3 style="margin:12px 0 6px;font-size:.96em">방문 전 3분 FAQ</h3>
          <div class="study-faq">
            ${faqs.map((f, idx) => `<details${idx === 0 ? ' open' : ''}><summary>${esc(f.q)}</summary><p class="sub" style="margin:6px 0 0">${esc(f.a)}</p></details>`).join('')}
          </div>
        </div>`;

        modal.querySelectorAll('[data-node]').forEach(g => {
          g.addEventListener('click', () => {
            activeId = g.getAttribute('data-node') || branches[0].id;
            renderStudy();
          });
        });
      }

      modal.classList.remove('hidden');
      document.body.classList.add('modal-open');
      renderStudy();
    }
  };

  // 노출
  root.MJ_FEATURES = {
    PWA,
    Weather,
    Nav,
    Certificate,
    Templestay,
    Synth,
    Meditation,
    I18N,
    Docent,
    AICounsel,
    NotebookStudio
  };

  // 지연 로딩된 경우 DOMContentLoaded가 이미 지났을 수 있으므로 두 경로를 모두 처리한다.
  let initialized = false;
  function initFeatures() {
    if (initialized) return;
    initialized = true;
    PWA.init();
    I18N.apply();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFeatures, { once: true });
  } else {
    initFeatures();
  }

})(window);
