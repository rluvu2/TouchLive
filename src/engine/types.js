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
 * @property {PlaceMeta} [meta]          발표 전까지 노출하지 않는다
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
 * @property {string} [metric]           지표 id — 판마다 지표도 뽑는 게임(crowd-mix)만, 예: "age20"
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
