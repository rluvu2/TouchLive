// @ts-check
/**
 * 게임 데이터 계약 — 명세 §4. 타입은 이 파일에만 정의한다(CLAUDE.md 5장).
 * 다른 파일은 `/** @typedef {import('../engine/types.js').SpotNode} SpotNode *\/`처럼 가져다 쓴다.
 * Phase 3에서 그대로 TypeScript interface가 된다.
 */

/** @typedef {'svg_map_crop' | 'snapshot_roi' | 'hex_grid' | 'card_grid'} RendererType */
/** @typedef {'highest' | 'lowest' | 'target_closest'} WinConditionType */

/**
 * @typedef {Object} SpotNode
 * @property {string} id                 장소 코드(AREA_CD), 예: "POI009"
 * @property {string} label              예: "광화문·덕수궁"
 * @property {string} [subLabel]         분류, 예: "고궁·문화유산"
 * @property {number} svgX               지도 좌표(m, 동쪽 +) — 해석 결정 #10
 * @property {number} svgY               지도 좌표(m, 남쪽 +)
 * @property {string} [groupColor]
 * @property {number} metricValue        결과 발표 전까지 화면에 노출하지 않는다
 * @property {string} metricUnit
 * @property {number} [tieBreakerValue]  2차 판정값(해석 결정 #6)
 * @property {PlaceMeta} [meta]          발표 전까지 노출하지 않는다. gas-sniper의 주유소는 StationMeta다(StationNode)
 */

/**
 * 장소 부가 정보 — places_live.json의 meta. hotspot · crowd-mix가 함께 쓴다(해석 결정 #23).
 * @typedef {Object} PlaceMeta
 * @property {string} congestLevel       여유 · 보통 · 약간 붐빔 · 붐빔
 * @property {number} ppltnMin
 * @property {number} ppltnMax
 * @property {number | null} rate2030    20·30대 비율(%)
 * @property {number[] | null} ageRates  연령대 비율(%) 8칸: 0~9세 · 10대 · 20대 · 30대 · 40대 · 50대 · 60대 · 70대 이상. 하나라도 비면 null
 * @property {number | null} femaleRate  여성 비율(%)
 * @property {string} ppltnTime          원천 기준 시각(ISO 8601, +09:00)
 */

/**
 * 주유소 부가 정보 — gas_live.json의 meta(gas-sniper, 해석 결정 #24). 가격은 발표 전까지 노출하지 않는다.
 * @typedef {Object} StationMeta
 * @property {string} name               오피넷 상호(원문). 마커 이름(label)은 이것을 줄인 것
 * @property {string} brand              상표 코드 — SKE · GSC · HDO · SOL · RTO(알뜰) · ETC(자가상표) …
 * @property {number | null} gasoline    휘발유 리터당 판매가격(원)
 * @property {number | null} diesel      경유 리터당 판매가격(원)
 * @property {string} near               가장 가까운 서울 주요 장소 이름 — 구역 이름("○○ 일대")에 쓴다
 */

/**
 * 주유소 노드 — meta만 StationMeta인 SpotNode.
 * @typedef {Omit<SpotNode, 'meta'> & { meta: StationMeta }} StationNode
 */

/**
 * @typedef {Object} MapSector
 * @property {string} sectorId
 * @property {string} sectorName
 * @property {{ x: number, y: number, w: number, h: number }} viewBox   지도 좌표의 구역 상자
 * @property {string[]} stationIds       구역 멤버 id(명세 필드명 그대로) — 8~20개
 */

/**
 * @typedef {Object} GameCartridge
 * @property {string} id
 * @property {string} title
 * @property {string} question
 * @property {RendererType} rendererType
 * @property {WinConditionType} winCondition
 * @property {number} [targetValue]
 * @property {MapSector} [activeSector]
 * @property {string} updatedAt
 * @property {string} attribution
 * @property {SpotNode[]} nodes
 */

/**
 * public/data/<name>.json — 라운드 필드를 뺀 GameCartridge(해석 결정 #2).
 * @typedef {Omit<GameCartridge, 'question' | 'winCondition' | 'targetValue' | 'activeSector'>} CartridgeData
 */

/**
 * 룰렛이 뽑는 룰.
 * @typedef {Object} RoundRule
 * @property {WinConditionType} winCondition
 * @property {number} [targetValue]      BLACKJACK일 때만
 * @property {string} [metric]           지표 id — 판마다 지표도 뽑는 게임만. crowd-mix는 무리(예: "age20"), gas-sniper는 유종("gasoline" · "diesel")
 */

/**
 * public/data/meta.json — 허브 티커용.
 * @typedef {Object} DataMeta
 * @property {string} updatedAt
 * @property {'live' | 'sample'} source
 * @property {number} placeCount
 * @property {number} activeCount
 * @property {Record<string, number>} levelCounts
 */

/**
 * public/data/gas_meta.json — 허브 티커용(gas-sniper).
 * @typedef {Object} GasMeta
 * @property {string} updatedAt          오피넷 반영 시각(ISO 8601, +09:00)
 * @property {'live' | 'sample'} source
 * @property {number} stationCount       서울 주유소 수
 * @property {string} [collectedAt]      받은 시각
 */

/**
 * public/data/bike_meta.json — 허브 티커용(bike-stock). 응답에 기준 시각이 없어 updatedAt도 받은 시각이다(해석 결정 #27).
 * @typedef {Object} BikeMeta
 * @property {string} updatedAt          받은 시각(ISO 8601, +09:00, 분 단위)
 * @property {'live' | 'sample'} source
 * @property {number} stationCount       서울 따릉이 대여소 수
 * @property {string} [collectedAt]      받은 시각
 */

/**
 * public/assets/seoul_places.geo.json의 장소 하나.
 * @typedef {Object} PlaceGeo
 * @property {string} id
 * @property {string} name
 * @property {string} [nameEn]
 * @property {string} category
 * @property {number} x                  대표점(지도 좌표)
 * @property {number} y
 * @property {number} areaKm2
 * @property {string[]} [contains]       이 영역이 품은 장소 id
 * @property {string} d                  영역 SVG path(지도 좌표)
 */

/**
 * @typedef {Object} GeoAsset
 * @property {number} version
 * @property {string} attribution
 * @property {{ x: number, y: number, w: number, h: number }} bounds
 * @property {PlaceGeo[]} places
 */

/**
 * 스냅 대상 — 렌더러가 넘겨주는 장소 마커의 표시 위치(지도 좌표, 해석 결정 #12).
 * @typedef {Object} SnapTarget
 * @property {string} id
 * @property {number} x
 * @property {number} y
 */

/**
 * 측정 이벤트 매개변수(GA4) — 이름은 docs/ANALYTICS.md 카탈로그 그대로 쓴다.
 * undefined · null · NaN · Infinity는 보내기 전에 빠진다(analytics.js sanitizeParams).
 * @typedef {Record<string, string | number | boolean | null | undefined>} TrackParams
 */

/**
 * 측정 이벤트를 보내는 함수 — 카트리지는 ctx.track으로 받는다(없으면 아무것도 보내지 않는다).
 * @typedef {(name: string, params?: TrackParams) => void} TrackFn
 */

/**
 * 화면 위 포인터 = 플레이어 한 명.
 * @typedef {Object} PlayerPointer
 * @property {string} key                't:<id>' 손가락 · 'm:<n>' PC 디버그 핀(Shift+클릭)
 * @property {number} slot               0~7 — 색 순서(--player-1 …)
 * @property {number} x                  지도 좌표
 * @property {number} y
 * @property {string} targetId           스냅된 장소 id
 * @property {boolean} pinned            손을 떼도 남는 포인터(PC 디버그 핀)
 */

/**
 * 선택 추적기가 알리는 변화 — 락온 게이지가 왜 처음부터인지 화면에 보이게 한다(QA 지침 1.2 · 2.2, 해석 결정 #28).
 * join 손가락 합류 · leave 손가락 뗌 · switch 다른 장소로 갈아탐 · full 8명이 차서 이 손가락은 빠짐(같은 손가락은 한 번만).
 * @typedef {Object} TrackerEvent
 * @property {'join' | 'leave' | 'switch' | 'full'} type
 * @property {string} key
 * @property {number} slot               full이면 -1
 * @property {number} x                  지도 좌표 — leave는 마지막 위치
 * @property {number} y
 * @property {number} progress           바뀌기 직전의 락온 진행률 0~1(full은 그대로 이어지는 진행률)
 */

/**
 * @typedef {Object} Pick
 * @property {number} slot
 * @property {string} nodeId
 */

/**
 * @typedef {Object} RankedEntry
 * @property {number} slot
 * @property {SpotNode} node
 * @property {number} score              1차 판정값(BLACKJACK은 |값 − 타깃|)
 * @property {number} rank               1부터. 완전 동률은 같은 순위
 * @property {boolean} isFirst
 * @property {boolean} isLast            꼴찌(당첨). 전원 동률이면 아무도 아니다
 */

export {};
