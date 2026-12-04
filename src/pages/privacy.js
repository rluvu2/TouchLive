// @ts-check
/**
 * 개인정보처리방침(privacy.html) — 측정(GA4)만 켠다. 광고는 넣지 않는다(해석 결정 #26).
 */
import { initAnalytics } from '../analytics/analytics.js';

initAnalytics({ pageType: 'privacy' });
