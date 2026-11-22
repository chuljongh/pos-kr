/*
 * GA4 전환 이벤트 전송 — GTM 컨테이너(GTM-WV2DSD9V) 규약에 맞춘 얇은 어댑터.
 *
 * 컨테이너의 GA4 이벤트 태그는 아래 조건에서만 발동한다.
 *   · 클릭 이벤트이고
 *   · "클릭된 요소 자체"가 [data-ga-event^='cta_click'] 에 매칭될 때
 * 조상 요소는 보지 않는다. 그래서 <a> 안의 <span>·<svg> 를 누르면 놓친다.
 * GA4 이벤트 이름 = 그 요소의 data-ga-event 값이므로 접두사 cta_click 이 필수다.
 *
 * 이 어댑터는 기존 CTA 클릭 태그와의 호환을 유지한다.
 * 접수 ID 같은 매개변수가 필요한 이벤트는 contact.js에서 기존 Google tag의
 * 공용 dataLayer 명령 큐로 전송한다. 직접 전화 링크도 같은 큐를 사용한다.
 * 별도 config나 태그를 중복 설치하지 않는다.
 */
(function () {
    'use strict';

    var SEL = '[data-ga-event^="cta_click"]';
    var PHONE_SELECTOR = 'a[data-ga-phone-event]';

    function googleTag() {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push(arguments);
    }

    function sendGaEvent(name) {
        if (!name || !document.body) return;
        var el = document.createElement('span');
        el.setAttribute('data-ga-event', name);
        el.style.display = 'none';
        document.body.appendChild(el);
        el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        setTimeout(function () { el.remove(); }, 1000);
    }

    window.sendGaEvent = sendGaEvent;

    // 자식 요소가 클릭된 경우를 대신 보낸다.
    // 클릭된 요소 자체가 매칭되면 GTM 이 이미 잡으므로 건너뛴다(중복 전송 방지).
    document.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || typeof t.closest !== 'function') return;
        var phoneLink = t.closest(PHONE_SELECTOR);
        if (phoneLink) {
            googleTag('event', phoneLink.getAttribute('data-ga-phone-event'), { send_to: 'G-J0YYEB5M7F' });
            return;
        }
        if (typeof t.matches === 'function' && t.matches(SEL)) return;
        var host = t.closest(SEL);
        if (host) sendGaEvent(host.getAttribute('data-ga-event'));
    });
})();
