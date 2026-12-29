import { bannerManifest } from './banner.js';
import { buyBarManifest } from './buy-bar.js';
import { bulletListManifest } from './bullet-list.js';
import { buttonManifest } from './button.js';
import { collapseManifest } from './collapse.js';
import { containerManifest } from './container.js';
import { contactBarManifest } from './contact-bar.js';
import { contentCardManifest } from './content-card.js';
import { contentListManifest } from './content-list.js';
import { countdownManifest } from './countdown.js';
import { couponManifest } from './coupon.js';
import { dividerManifest } from './divider.js';
import { footerManifest } from './footer.js';
import { formManifest } from './form.js';
import { goodsCardManifest } from './goods-card.js';
import { goodsListManifest } from './goods-list.js';
import { gridManifest } from './grid.js';
import { imageManifest } from './image.js';
import { imageTextManifest } from './image-text.js';
import { memberCardManifest } from './member-card.js';
import { noticeBarManifest } from './notice-bar.js';
import { pageManifest } from './page.js';
import { priceManifest } from './price.js';
import { productDetailManifest } from './product-detail.js';
import { productListManifest } from './product-list.js';
import { progressManifest } from './progress.js';
import { ratingManifest } from './rating.js';
import { reviewCardManifest } from './review-card.js';
import { richTextManifest } from './rich-text.js';
import { searchBarManifest } from './search-bar.js';
import { sectionTitleManifest } from './section-title.js';
import { spacerManifest } from './spacer.js';
import { statRowManifest } from './stat-row.js';
import { stepsManifest } from './steps.js';
import { tagGroupManifest } from './tag-group.js';
import { textManifest } from './text.js';
import { videoManifest } from './video.js';
import type { ComponentManifest } from '../types.js';

// 保留物料的跨包伴生导出（console 三预设组装消费缺省列；类型供编辑器/运行时共用）
export { productDetailDefaultProps, productDetailManifest } from './product-detail.js';
export type { ProductDetailProps } from './product-detail.js';
export { productListDefaultProps, productListManifest } from './product-list.js';
export type { ProductListCardLayout, ProductListItemAction, ProductListPageMode, ProductListProps, ProductListSortKey } from './product-list.js';

/**
 * 内置物料（原方案 §48）：
 * - 结构 layout：page/container/grid/divider
 * - 基础 basic：text/image/button/section-title/video/spacer/rich-text/tag-group/
 *   bullet-list/progress/steps/collapse
 * - 营销 marketing：banner
 * - 活动 activity：notice-bar/countdown/coupon
 * - 企业站 corporate：image-text/footer/stat-row/contact-bar
 * - 电商 ecommerce：goods-card/goods-list/price/rating/review-card/buy-bar/search-bar/member-card
 * - 业务 business：content-list/content-card（M5，替代原方案 goods-* 的业务验证位）/
 *   product-list（spec v2：列表页保留物料，C 端原生渲染）/
 *   product-detail（spec v1.0：详情页保留物料，实例走路由 query，C 端原生渲染）
 */
export const BUILTIN_MATERIALS: Array<ComponentManifest> = [
  pageManifest,
  containerManifest,
  gridManifest,
  dividerManifest,
  textManifest,
  imageManifest,
  buttonManifest,
  sectionTitleManifest,
  videoManifest,
  spacerManifest,
  richTextManifest,
  tagGroupManifest,
  bulletListManifest,
  progressManifest,
  stepsManifest,
  collapseManifest,
  bannerManifest,
  noticeBarManifest,
  countdownManifest,
  couponManifest,
  imageTextManifest,
  footerManifest,
  statRowManifest,
  contactBarManifest,
  goodsCardManifest,
  goodsListManifest,
  priceManifest,
  ratingManifest,
  reviewCardManifest,
  buyBarManifest,
  searchBarManifest,
  memberCardManifest,
  formManifest,
  contentListManifest,
  contentCardManifest,
  productListManifest,
  productDetailManifest,
];

/**
 * 保留物料清单（一等代码概念，架构定稿 spec §1.2）：BUILTIN_MATERIALS 中
 * manifest.reserved === true 的子集。机器可读家族清单——键集由 index.test.ts
 * 断言锁定（防漂移），新增/下线保留物先改该断言再动物料。
 */
export const RESERVED_MATERIALS: Array<ComponentManifest> = BUILTIN_MATERIALS.filter((m) => m.reserved);
