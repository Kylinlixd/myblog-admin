<template>
  <div class="dynamic-detail-container cinematic-page">
    <div v-if="loading" class="loading-state">
      <a-spin />
      <p>{{ t('detail.loading') }}</p>
    </div>
    
    <div v-else-if="!dynamic" class="error-state">
      <p>{{ detailErrorKind === 'not-found' ? t('detail.articleNotFound') : t('detail.articleLoadFailed') }}</p>
      <a-button v-if="detailErrorKind !== 'not-found'" type="primary" @click="fetchDynamicDetail(route.params.id)">{{ t('common.retry') }}</a-button>
    </div>
    
    <div v-else class="article-reading-shell">
      <!-- 进度条必须传送到 body：它要压在悬浮导航的遮罩带之上，而 .site-main 是
           z-index: --z-content 的层叠上下文，留在里面再怎么写 z-index 也翻不过导航。 -->
      <Teleport to="body">
        <div class="reading-progress" aria-hidden="true"><span :style="{ width: `${readingProgress}%` }"></span></div>
      </Teleport>
      <header class="article-header">
        <router-link class="article-origin" :to="readingOrigin.to">{{ readingOrigin.label }}</router-link>
        <h1 class="dynamic-title">{{ displayTitle }}</h1>
        <p v-if="dynamic.summary || dynamic.excerpt" class="article-summary">{{ dynamic.summary || dynamic.excerpt }}</p>
        <div class="dynamic-meta">
          <span class="dynamic-date">{{ formatDate(dynamic.created_at) }}</span>
          <span>{{ dynamic.views || 0 }} {{ t('categoryDetail.reading') }}</span>
          <span >{{ t('detail.readingTime', { n: readingMinutes }) }}</span>
          <span v-if="dynamic.category?.name">{{ dynamic.category.name }}</span>
        </div>
        <div v-if="translationBanner" class="mt-banner" :class="`mt-banner--${translationBanner.kind}`" role="status">
          <span class="mt-banner__badge">{{ translationBanner.title }}</span>
          <span class="mt-banner__text">{{ translationBanner.text }}</span>
          <button v-if="translationBanner.retryable" type="button" class="mt-banner__retry" @click="fetchTranslation">
            {{ t('common.retry') }}
          </button>
        </div>
      </header>

      <div v-if="seriesNav" class="article-series">
        <router-link class="article-series__title" :to="`/blog/collections/${seriesNav.id}`">
          <span class="article-series__eyebrow">{{ t('detail.series') }}</span>
          <strong>{{ seriesNav.title }}</strong>
          <span class="article-series__position">{{ t('detail.seriesPosition', { index: seriesNav.index, total: seriesNav.total }) }}</span>
        </router-link>
        <nav v-if="seriesNav.prev || seriesNav.next" class="article-series__pager" :aria-label="t('detail.seriesNavAria')">
          <router-link
            v-if="seriesNav.prev"
            class="article-series__link"
            :to="{ path: `/blog/dynamics/${seriesNav.prev.id}`, query: contextQuery }"
          >
            <span class="article-series__direction">{{ t('detail.seriesPrev') }}</span>
            <span class="article-series__name">{{ seriesNav.prev.title }}</span>
          </router-link>
          <router-link
            v-if="seriesNav.next"
            class="article-series__link article-series__link--next"
            :to="{ path: `/blog/dynamics/${seriesNav.next.id}`, query: contextQuery }"
          >
            <span class="article-series__direction">{{ t('detail.seriesNext') }}</span>
            <span class="article-series__name">{{ seriesNav.next.title }}</span>
          </router-link>
        </nav>
      </div>

      <div v-if="tocItems.length" class="mobile-toc-panel">
        <button class="mobile-toc-trigger" type="button" :aria-expanded="tocOpen" aria-controls="mobile-article-toc" @click="tocOpen = !tocOpen">
          <span>{{ t('detail.toc') }}</span><span>{{ tocOpen ? t('detail.tocCollapse') : t('detail.tocChapters', { n: tocItems.length }) }}</span>
        </button>
        <nav v-if="tocOpen" id="mobile-article-toc" class="mobile-toc-list" :aria-label="t('detail.tocAria')">
          <button v-for="item in tocItems" :key="item.id" type="button" :class="[`toc-level-${item.level}`, { 'is-active': activeTocId === item.id }]" :aria-current="activeTocId === item.id ? 'location' : undefined" @click="scrollToHeading(item.id)">{{ item.text }}</button>
        </nav>
      </div>

      <div class="article-layout" :class="{ 'article-layout--without-toc': !tocItems.length }">
        <main
          class="article-main-column article-content-card cinematic-card"
          @click="handleArticleImageClick"
          @keydown="handleArticleImageKeydown"
        >
          <div v-if="topMediaItems.length" class="dynamic-media">
            <template v-for="item in topMediaItems" :key="item.url">
              <div v-if="isMediaUnavailable(item.url)" class="media-unavailable" role="status">{{ t('detail.mediaUnavailable') }}</div>
              <img v-else-if="item.type === 'image'" class="dynamic-media__image" :src="item.url" :alt="item.name || t('detail.dynamicImage')" loading="lazy" decoding="async" @error="markMediaUnavailable(item.url)" />
              <audio v-else-if="item.type === 'audio'" class="dynamic-media__audio" controls preload="metadata" :src="item.url" @error="markMediaUnavailable(item.url)">{{ t('detail.audioNotSupported') }}</audio>
              <video v-else-if="item.type === 'video'" class="dynamic-media__video" controls preload="metadata" :src="item.url" :poster="item.posterUrl || undefined" playsinline @error="markMediaUnavailable(item.url)">{{ t('detail.videoNotSupported') }}</video>
            </template>
          </div>
          <div ref="articleBodyRef" class="dynamic-body markdown-body reading-frame" v-html="renderedArticleContent"></div>

          <section v-if="attachmentItems.length" class="dynamic-attachments" aria-labelledby="article-attachments-title">
            <h2 id="article-attachments-title" class="dynamic-attachments__title">
              {{ t('detail.attachments') }}
              <span>{{ attachmentItems.length }}</span>
            </h2>
            <ul class="dynamic-attachments__list">
              <li v-for="item in attachmentItems" :key="item.url" class="dynamic-attachment">
                <span class="dynamic-attachment__icon" aria-hidden="true">
                  <component :is="attachmentIcon(item)" />
                </span>
                <span class="dynamic-attachment__body">
                  <span class="dynamic-attachment__name" :title="attachmentLabel(item)">{{ attachmentLabel(item) }}</span>
                  <small class="dynamic-attachment__meta">{{ attachmentMeta(item) }}</small>
                </span>
                <a
                  class="dynamic-attachment__action"
                  :href="item.url"
                  target="_blank"
                  rel="noopener"
                  :aria-label="`${attachmentAction(item)}${attachmentLabel(item)}`"
                  @click.prevent="openMedia(item)"
                >
                  {{ attachmentAction(item) }}
                </a>
              </li>
            </ul>
          </section>

          <div class="dynamic-footer">
            <a
              href="/tools/random-lex/index.html"
              target="_blank"
              rel="noopener noreferrer"
              class="learn-in-tools"
            >
              <thunderbolt-outlined />
              {{ t('tools.openArticle') }}
            </a>
            <div class="dynamic-tags" v-if="dynamic.tags && dynamic.tags.length">
              <span class="tag-label">{{ t('detail.tagLabel') }}</span>
              <router-link 
                v-for="tag in dynamic.tags" 
                :key="tag.id"
                :to="{ path: `/blog/tags/${tag.id}`, query: contextQuery }"
                class="tag-item"
              >
                {{ tag.name }}
              </router-link>
            </div>
          </div>
          <nav v-if="adjacent.prev || adjacent.next" class="article-adjacent" :aria-label="t('detail.articleNavAria')">
            <router-link
              v-if="adjacent.prev"
              :to="{ path: `/blog/dynamics/${adjacent.prev.id}`, query: contextQuery }"
              class="article-adjacent__item article-adjacent__item--prev"
            >
              <span class="article-adjacent__direction"><left-outlined /> {{ t('detail.prevArticle') }}</span>
              <strong>{{ adjacent.prev.title }}</strong>
              <small>{{ adjacent.prev.category?.name || t('detail.continueReading') }}</small>
            </router-link>
            <span v-else class="article-adjacent__item article-adjacent__item--spacer" aria-hidden="true"></span>
            <router-link
              v-if="adjacent.next"
              :to="{ path: `/blog/dynamics/${adjacent.next.id}`, query: contextQuery }"
              class="article-adjacent__item article-adjacent__item--next"
            >
              <span class="article-adjacent__direction">{{ t('detail.nextArticle') }} <right-outlined /></span>
              <strong>{{ adjacent.next.title }}</strong>
              <small>{{ adjacent.next.category?.name || t('detail.continueReading') }}</small>
            </router-link>
            <span v-else class="article-adjacent__item article-adjacent__item--spacer" aria-hidden="true"></span>
          </nav>
          <!-- 相关推荐：按第一个标签取同标签文章（纯前端，复用标签流接口） -->
          <section v-if="related.length" class="article-related" :aria-label="t('detail.related')">
            <h3 class="article-related__title">{{ t('detail.related') }}</h3>
            <router-link
              v-for="item in related"
              :key="item.id"
              :to="{ path: `/blog/dynamics/${item.id}`, query: contextQuery }"
              class="article-related__item"
            >
              <strong>{{ item.title }}</strong>
              <small>{{ item.views || 0 }} {{ t('categoryDetail.reading') }}</small>
            </router-link>
          </section>
          <!-- 正文、标签、相邻文章和评论共用同一张内容卡片。 -->
          <div class="comment-section">
            <div class="comment-header">
              <h3>{{ t('detail.comments') }} ({{ commentTotal }})</h3>
            </div>

            <div class="comment-form">
              <CommentComposer :loading="isSubmittingComment" :reset-key="commentComposerResetKey" @submit="submitComment" />
            </div>

            <div class="comment-list">
              <div v-if="commentList && commentList.length > 0">
                <CommentThread
                  v-for="comment in commentList"
                  :key="comment.id"
                  :comment="comment"
                  :loading-more="loadingMoreReplies.includes(comment.id)"
                  @reply="startReply"
                  @more="loadMoreReplies"
                >
                  <template #reply-editor="{ comment: target }">
                    <div v-if="replyingTo?.id === target.id" class="reply-editor reply-editor--inline">
                      <div class="reply-editor__meta">
                        <span>{{ t('detail.replyTo', { name: target.nickname || t('detail.anonymousUser') }) }}</span>
                        <button class="reply-editor__cancel" type="button" @click="cancelReply">{{ t('detail.cancelReply') }}</button>
                      </div>
                      <a-textarea v-model:value="replyContent" :rows="3" :max-length="500" show-count :placeholder="t('detail.replyPlaceholder')" />
                      <a-button type="primary" :loading="isSubmittingComment" @click="submitReply">{{ t('detail.submitReply') }}</a-button>
                    </div>
                  </template>
                </CommentThread>
              </div>
              <div v-else class="no-comments">{{ t('detail.noComments') }}</div>
            </div>

            <div v-if="commentList && commentList.length > 0" class="comment-pagination">
              <a-pagination
                v-model:current="commentPage"
                :total="commentTotal"
                :pageSize="commentPageSize"
                @change="handleCommentPageChange"
              />
            </div>
          </div>
        </main>

        <aside v-if="tocItems.length" class="article-side-column" :style="{ top: `${tocTop}px` }">
          <div class="article-toc">
            <span class="article-toc__cursor" aria-hidden="true"></span>
            <div class="article-toc__title">{{ t('detail.toc') }}</div>
            <nav :aria-label="t('detail.tocAria')">
              <button v-for="item in tocItems" :key="item.id" type="button" :class="[`toc-level-${item.level}`, { 'is-active': activeTocId === item.id }]" :aria-current="activeTocId === item.id ? 'location' : undefined" @click="scrollToHeading(item.id)">{{ item.text }}</button>
            </nav>
          </div>
        </aside>
      </div>

      <ArticleImageLightbox
        :open="imageViewer.open"
        :images="imageViewer.images"
        :start-index="imageViewer.index"
        @close="imageViewer.open = false"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref, nextTick, onMounted, onBeforeUnmount, onUpdated, watch } from 'vue'
import { useRoute } from 'vue-router'
import { getBlogDynamicDetail, getBlogCollectionDetail, getDynamicTranslation, increaseDynamicView, commentDynamic, getDynamicComments, getAdjacentDynamics, getTagDynamics } from '@/api/blog'
import { currentLocale, t } from '@/i18n'
import { useAppStore } from '@/stores/app'
import { useUserStore } from '@/stores/user'
import dayjs from 'dayjs'
import {
  FileExcelOutlined,
  FileOutlined,
  FilePdfOutlined,
  FilePptOutlined,
  FileTextOutlined,
  FileWordOutlined,
  FileZipOutlined,
  LeftOutlined,
  RightOutlined,
  ThunderboltOutlined
} from '@ant-design/icons-vue'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import python from 'highlight.js/lib/languages/python'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import 'highlight.js/styles/atom-one-light.css'
import { message } from 'ant-design-vue'
import DOMPurify from 'dompurify'
import CommentThread from '@/components/blog/CommentThread.vue'
import CommentComposer from '@/components/blog/CommentComposer.vue'
import { createMarkdownRenderer } from '@/utils/markdownRenderer'
import { bindCodeBlockInteractions, disposeCodeBlockInteractions } from '@/utils/blogCodeBlocks'
import { applyArticleSeoMeta, excerptFromMarkdown } from '@/utils/seoMeta'
import { collectAllPages, normalizeCollectionResponse } from '@/api/collections'
import { enhanceBlogTables } from '@/utils/blogTables'
import { collectArticleHeadings, getActiveHeadingId } from '@/utils/articleNavigation'
import { attachmentKind, attachmentLabel, mediaKey, normalizeMediaItems } from '@/utils/blogMedia'
import { readCommentIdentity } from '@/utils/commentIdentity'
import ArticleImageLightbox from '@/components/blog/ArticleImageLightbox.vue'

Object.entries({ bash, css, javascript, json, python, sql, typescript, xml }).forEach(
  ([language, definition]) => hljs.registerLanguage(language, definition)
)

// 创建 Markdown 渲染器
const md = createMarkdownRenderer({
  highlight: function (str, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(str, { language: lang }).value
      } catch (__) {}
    }
    return '' // 使用默认的转义
  }
})

const hydrateCurrentUserAvatar = (comment) => {
  if (!comment || comment.avatar || !userStore.isLoggedIn || !userStore.avatar) return comment
  const names = [userStore.nickname, userStore.username].filter(Boolean)
  const hydrated = names.includes(comment.nickname) ? { ...comment, avatar: userStore.avatar } : comment
  if (hydrated.replies_preview?.length) {
    hydrated.replies_preview = hydrated.replies_preview.map(hydrateCurrentUserAvatar)
  }
  return hydrated
}

// 渲染 Markdown 内容
const renderMarkdown = (content) => {
  if (!content) return ''
  return DOMPurify.sanitize(md.render(content))
}

const route = useRoute()
const appStore = useAppStore()
const userStore = useUserStore()
const dynamic = ref(null)
// 翻译层：中文显示原文，其他语言走 /translation/ 接口（首次生成较慢，结果缓存在后端）
const translationState = ref({ status: 'idle', data: null })
const isZhLocale = computed(() => currentLocale.value === 'zh')
const displayTitle = computed(() => (
  !isZhLocale.value && translationState.value.status === 'ready'
    ? translationState.value.data.title
    : dynamic.value?.title || ''
))
const displayContent = computed(() => (
  !isZhLocale.value && translationState.value.status === 'ready'
    ? translationState.value.data.content
    : dynamic.value?.content || ''
))
const renderedArticleContent = computed(() => renderMarkdown(displayContent.value))
const translationBanner = computed(() => {
  if (isZhLocale.value || !dynamic.value) return null
  const { status } = translationState.value
  if (status === 'loading') return { kind: 'loading', title: t('detail.machineTitle'), text: t('detail.translating') }
  if (status === 'failed') return { kind: 'failed', title: t('detail.machineTitle'), text: t('detail.mtFailed'), retryable: true }
  if (status === 'ready') return { kind: 'ready', title: t('detail.machineTitle'), text: t('detail.mtNotice') }
  return null
})
const unavailableMediaUrls = ref(new Set())
const adjacent = ref({ prev: null, next: null })
const related = ref([])
const seriesNav = ref(null)

// 从拾光（分类/合集）进来的文章带 ?from=light：导航继续停在拾光，
// 标签页与上/下一篇也透传来源，返回入口指向拾光；否则按内容归属回书遇。
const isLightContext = computed(() => route.query.from === 'light')
const contextQuery = computed(() => (isLightContext.value ? { from: 'light' } : {}))
const readingOrigin = computed(() => (isLightContext.value
  ? { to: '/blog/categories', label: t('detail.backToLight') }
  : { to: '/blog/blogdynamic', label: t('detail.backToBook') }))

const contentContainsMedia = (url) => {
  const content = dynamic.value?.content || ''
  if (!content || !url) return false
  // 正文里写的是 /x.svg，media_urls 可能带 ?v=6，按去查询串的路径比较才不会把同一张图渲染两次
  return content.includes(url) || content.includes(mediaKey(url))
}

const dynamicMediaItems = computed(() => normalizeMediaItems(dynamic.value))
const visibleDynamicMediaItems = computed(() => dynamicMediaItems.value.filter(
  (item) => item.type !== 'image' || !contentContainsMedia(item.url)
))
const topMediaItems = computed(() => visibleDynamicMediaItems.value.filter(
  (item) => ['image', 'audio', 'video'].includes(item.type)
))
const attachmentItems = computed(() => visibleDynamicMediaItems.value.filter(
  (item) => !['image', 'audio', 'video'].includes(item.type)
))
const dynamicMediaUrls = computed(() => topMediaItems.value.map((item) => item.url))

const formatFileSize = (size) => {
  const value = Number(size) || 0
  if (!value) return ''
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

const ATTACHMENT_ICONS = {
  pdf: FilePdfOutlined,
  word: FileWordOutlined,
  excel: FileExcelOutlined,
  slide: FilePptOutlined,
  archive: FileZipOutlined,
  code: FileTextOutlined,
  file: FileOutlined
}
const ATTACHMENT_LABEL_KEYS = {
  pdf: 'attachment.pdf',
  word: 'attachment.word',
  excel: 'attachment.excel',
  slide: 'attachment.slide',
  archive: 'attachment.archive',
  code: 'attachment.code',
  file: 'attachment.file'
}
const attachmentIcon = (item) => ATTACHMENT_ICONS[attachmentKind(item.url)] || FileOutlined
const attachmentMeta = (item) => {
  const kind = attachmentKind(item.url)
  return [t(ATTACHMENT_LABEL_KEYS[kind] || 'attachment.file'), formatFileSize(item.size)].filter(Boolean).join(' · ')
}
// PDF 与文本类在浏览器里看比下载更顺手，压缩包等二进制文件则直接下载。
const attachmentAction = (item) => (['pdf', 'code'].includes(attachmentKind(item.url)) ? t('attachment.open') : t('attachment.download'))
const markMediaUnavailable = (url) => unavailableMediaUrls.value.add(url)
const isMediaUnavailable = (url) => unavailableMediaUrls.value.has(url)
const openMedia = async (item) => {
  const popup = window.open('', '_blank')
  if (!popup) return window.location.assign(item.url)
  if (new URL(item.url, window.location.href).origin !== window.location.origin) return popup.location.assign(item.url)
  try {
    const response = await fetch(item.url, { method: 'HEAD' })
    if (response.ok) return popup.location.assign(item.url)
    popup.close()
    if (response.status === 404) markMediaUnavailable(item.url)
    else message.error(t('detail.mediaLoadFailed'))
  } catch {
    popup.close()
    message.error(t('detail.mediaLoadFailed'))
  }
}
const loading = ref(true)

// 正文图片查看器：只收集文章卡片里的真实内容图，排除评论、附件和装饰图。
const IMAGE_VIEWER_EXCLUDES = '.comment-section, .article-adjacent, .dynamic-attachments, .article-header'
const isViewableImage = (image) => image && !image.closest(IMAGE_VIEWER_EXCLUDES)

const collectArticleImages = (clicked) => {
  const root = clicked.closest('.article-main-column')
  if (!root) return null
  const nodes = [...root.querySelectorAll('.dynamic-media img, .dynamic-body img')]
    .filter(isViewableImage)
    .filter((image) => image.naturalWidth === 0 || image.naturalWidth >= 120)
  if (!nodes.length) return null

  // 同一张图可能同时来自正文和媒体列表（地址差一个 ?v=），只保留第一次出现
  const images = []
  const seen = new Set()
  let index = 0
  for (const image of nodes) {
    const src = image.currentSrc || image.src
    const key = mediaKey(src)
    if (seen.has(key)) continue
    if (image === clicked) index = images.length
    seen.add(key)
    images.push({ src, alt: image.alt || '' })
  }
  if (!images.length) return null
  return { images, index }
}

const openArticleImage = (clicked) => {
  const payload = collectArticleImages(clicked)
  if (!payload) return
  imageViewer.images = payload.images
  imageViewer.index = payload.index
  imageViewer.open = true
}

const IMAGE_LINK = /\.(avif|bmp|gif|jpe?g|png|svg|webp)(?:$|[?#])/i
const handleArticleImageClick = (event) => {
  const image = event.target.closest('img')
  if (!image || !isViewableImage(image)) return
  const anchor = image.closest('a')
  const href = anchor?.getAttribute('href') || ''
  // 图片是链接且指向别的页面时，尊重原链接；指向图片本身（常见于“点开看原图”）才接管。
  if (href && !IMAGE_LINK.test(href) && href !== image.getAttribute('src')) return
  event.preventDefault()
  openArticleImage(image)
}

const handleArticleImageKeydown = (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return
  const image = event.target.closest('img')
  if (!image || image.tabIndex < 0 || !isViewableImage(image)) return
  event.preventDefault()
  openArticleImage(image)
}

const decorateArticleImages = () => {
  const root = document.querySelector('.article-main-column')
  if (!root) return
  root.querySelectorAll('.dynamic-media img, .dynamic-body img').forEach((image) => {
    if (!isViewableImage(image)) return
    image.tabIndex = 0
    image.setAttribute('role', 'button')
    image.setAttribute('aria-label', t('detail.viewLargeImage', { alt: image.alt ? `：${image.alt}` : '' }))
  })
}

const detailErrorKind = ref('')
let detailRequestSequence = 0
const articleBodyRef = ref(null)
const imageViewer = reactive({ open: false, images: [], index: 0 })
const tocItems = ref([])
const tocOpen = ref(false)
const activeTocId = ref('')
const tocTop = ref(96)
const readingProgress = ref(0)
const readingMinutes = ref(1)
let stopHeadingObserver = () => {}

// 评论相关
const commentContent = ref('')
const nickname = ref('')
const email = ref('')
const website = ref('')
const commentComposerResetKey = ref(0)
const isSubmittingComment = ref(false)
const commentList = ref([])
const commentPage = ref(1)
const commentPageSize = ref(10)
const commentTotal = ref(0)
const replyingTo = ref(null)
const replyContent = ref('')

const formatDate = (date) => {
  // 字段缺失时不要落到 dayjs(undefined)（会被渲染成当前时间）
  return date ? dayjs(date).format('YYYY-MM-DD HH:mm') : ''
}

const syncArticleNavigation = async () => {
  await nextTick()
  if (!articleBodyRef.value) return
  stopHeadingObserver()
  tocItems.value = collectArticleHeadings(articleBodyRef.value)
  activeTocId.value = tocItems.value[0]?.id || ''
  updateTocPosition()
  // The aside itself is rendered by the same update as the heading list; a
  // frame later guarantees its measured height and the card's final position
  // are available for the initial alignment.
  requestAnimationFrame(updateTocPosition)
  // Keep a single scroll based source of truth for the active heading. The
  // previous IntersectionObserver callback could run with stale heading
  // geometry after the article DOM was hydrated, leaving the first item
  // highlighted while the reader had already moved further down.
  bindCodeBlockInteractions(articleBodyRef.value)
  enhanceBlogTables(articleBodyRef.value)
  decorateArticleImages()
}

// The article body is rendered only after the loading branch is removed. Bind
// once per article after that Vue update so controls attach to the final
// v-html DOM. 滚动进度等状态更新同样会触发 update：绑定类操作按文章 id
// 做一次性标记，避免每帧全量 querySelectorAll。标记里带上语言代码：
// 切换语言后代码块按钮的文案/aria-label 需要按新语言重新绑定。
onUpdated(() => {
  const body = articleBodyRef.value
  const articleId = dynamic.value?.id
  if (!body || articleId == null) return
  const enhancedKey = `${articleId}:${currentLocale.value}`
  if (body.dataset.blogEnhanced === enhancedKey) return
  body.dataset.blogEnhanced = enhancedKey
  bindCodeBlockInteractions(body)
  enhanceBlogTables(body)
  decorateArticleImages()
  if (tocItems.value.length) requestAnimationFrame(updateTocPosition)
})

const hydrateLazyMedia = async () => {
  await nextTick()
  articleBodyRef.value?.querySelectorAll('img').forEach((image) => {
    image.loading = 'lazy'
    image.decoding = 'async'
  })
  decorateArticleImages()
}

const updateReadingProgress = () => {
  const element = articleBodyRef.value
  if (!element) return
  updateTocPosition()
  const rect = element.getBoundingClientRect()
  const total = Math.max(1, element.offsetHeight - window.innerHeight * 0.65)
  const travelled = Math.min(total, Math.max(0, window.innerHeight * 0.35 - rect.top))
  readingProgress.value = Math.round((travelled / total) * 100)
  if (tocItems.value.length) activeTocId.value = getActiveHeadingId(tocItems.value, getReadingOffset())
}

// The site shell owns the page scroll area, which prevents native sticky
// positioning from sticking to the viewport in some browsers. Keep the rail
// fixed and clamp its top edge to the article card until it reaches the
// header reading line, reproducing sticky behaviour without losing the
// article-column anchor.
const updateTocPosition = () => {
  const card = document.querySelector('.article-content-card')
  const side = document.querySelector('.article-side-column')
  if (!card || !side) return
  const cardTop = card.getBoundingClientRect().top
  const sideHeight = side.getBoundingClientRect().height || 0
  const minTop = getReadingOffset()
  const maxTop = Math.max(minTop, window.innerHeight - sideHeight - 24)
  tocTop.value = Math.round(Math.min(maxTop, Math.max(minTop, cardTop)))
}

const READING_OFFSET_FALLBACK = 96

const getReadingOffset = () => {
  // 阅读线的唯一定义在 CSS 的 --reading-offset（导航药丸高度 + 余量），
  // 原生锚点用的 scroll-margin-top 也读它。这里优先取运行时值，取不到就用兜底常量。
  const shell = document.querySelector('.article-reading-shell')
  const declared = shell ? Number.parseFloat(getComputedStyle(shell).getPropertyValue('--reading-offset')) : Number.NaN
  return Number.isFinite(declared) && declared > 0 ? declared : READING_OFFSET_FALLBACK
}

const scrollToHeading = (id) => {
  const heading = document.getElementById(id)
  if (heading) {
    const top = heading.getBoundingClientRect().top + window.scrollY - getReadingOffset()
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }
  tocOpen.value = false
}

const resetArticleScrollPosition = () => {
  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'
  const scrollingElement = document.scrollingElement
  if (scrollingElement) scrollingElement.scrollTop = 0
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
}

// 获取评论列表（序号守卫：快速切换文章/翻页时丢弃过期响应）
let commentRequestSequence = 0
const fetchComments = async (requestedId = dynamic.value?.id) => {
  const dynamicId = requestedId
  if (!dynamicId) return
  const sequence = ++commentRequestSequence

  try {
    const result = await getDynamicComments(dynamicId, {
      page: commentPage.value,
      pageSize: commentPageSize.value,
      thread: 1
    })


    if (sequence !== commentRequestSequence || String(route.params.id) !== String(dynamicId)) return

    if (result && result.code === 200 && result.data) {
      commentList.value = (result.data.items ?? (result.data.list || [])).map(hydrateCurrentUserAvatar)
      commentTotal.value = result.data.commentTotal ?? result.data.total ?? 0
      commentPageSize.value = result.data.pageSize || 10
    } else {
      console.error('获取评论列表失败:', result?.message)
      message.error(t('detail.loadCommentsFailed'))
    }
  } catch (error) {
    if (sequence !== commentRequestSequence) return
    console.error('获取评论失败:', error)
    message.error(t('detail.loadCommentFailed'))
  }
}

const fetchSeriesContext = async (requestedId) => {
  const collections = dynamic.value?.collections || []
  if (!collections.length) { seriesNav.value = null; return }
  try {
    const result = await getBlogCollectionDetail(collections[0].id)
    if (String(route.params.id) !== String(requestedId)) return
    if (result?.code !== 200 || !result.data) { seriesNav.value = null; return }
    const items = result.data.items || []
    const index = items.findIndex((item) => String(item.id) === String(requestedId))
    if (index < 0) { seriesNav.value = null; return }
    seriesNav.value = {
      id: result.data.id,
      title: result.data.title || collections[0].title,
      index: index + 1,
      total: items.length,
      prev: items[index - 1] || null,
      next: items[index + 1] || null
    }
  } catch {
    if (String(route.params.id) === String(requestedId)) seriesNav.value = null
  }
}

// 相关推荐：按文章第一个标签取同标签流，过滤自身，最多 4 篇。
// 无标签或接口失败时静默隐藏——它是加分项，不能拖累正文。
const fetchRelated = async (requestedId, tags) => {
  related.value = []
  const tagId = tags?.[0]?.id
  if (!tagId) return
  try {
    const response = await getTagDynamics(tagId, { page: 1, pageSize: 9 })
    if (String(route.params.id) !== String(requestedId)) return
    const items = response?.data?.items ?? response?.data?.dynamics ?? []
    related.value = items
      .filter((item) => String(item.id) !== String(requestedId))
      .slice(0, 4)
  } catch {
    /* 静默 */
  }
}

const fetchAdjacent = async (requestedId) => {
  try {
    const result = await getAdjacentDynamics(requestedId)
    if (String(route.params.id) !== String(requestedId)) return
    const payload = result?.data || {}
    adjacent.value = {
      prev: payload.prev || null,
      next: payload.next || null
    }
  } catch {
    if (String(route.params.id) === String(requestedId)) {
      adjacent.value = { prev: null, next: null }
    }
  }
}

// 提交评论
const submitComment = async (payload = {}) => {
  if (!dynamic.value) return
  
  try {
    if (isSubmittingComment.value) return
    isSubmittingComment.value = true
    
    const commentData = {
      dynamic_id: dynamic.value.id,
      content: DOMPurify.sanitize(payload.content || commentContent.value),
      nickname: DOMPurify.sanitize(payload.nickname || nickname.value || (userStore.isLoggedIn ? (userStore.nickname || userStore.username) : '') || ''),
      email: DOMPurify.sanitize(payload.email || email.value || ''),
      website: DOMPurify.sanitize(payload.website || website.value || ''),
      hp: typeof payload.hp === 'string' ? payload.hp : '',
      ...(replyingTo.value ? { parent_id: replyingTo.value.id } : {})
    }
    
    const result = await commentDynamic(dynamic.value.id, commentData)
    
    if (result && result.code === 200) {
      if (result.data?.status === 'pending') {
        message.info(t('detail.commentPendingReview'))
      } else {
        message.success(t('detail.commentPublished'))
      }
      commentContent.value = ''
      nickname.value = ''
      email.value = ''
      website.value = ''
      commentComposerResetKey.value += 1
      replyContent.value = ''
      replyingTo.value = null
      commentPage.value = 1
      await fetchComments()
    } else {
      message.error(result?.message || t('detail.commentFailed'))
    }
  } catch (error) {
    if (error?.errorFields) {
      message.error(t('detail.commentCheckContent'))
    } else {
      console.error('评论失败:', error)
      message.error(error.message || t('detail.commentRetryLater'))
    }
  } finally {
    isSubmittingComment.value = false
  }
}

const startReply = (comment) => {
  replyingTo.value = comment
  replyContent.value = ''
}
const cancelReply = () => { replyingTo.value = null; replyContent.value = '' }
const submitReply = async () => {
  const content = replyContent.value.trim()
  if (!replyingTo.value || !content || isSubmittingComment.value) return
  // 内联回复没有自己的身份表单：用评论器记忆在 localStorage 的身份，
  // 没有就留空走匿名（后端同样接受）
  const identity = readCommentIdentity()
  await submitComment({
    content,
    nickname: identity.nickname || '',
    email: identity.email || '',
    website: identity.website || ''
  })
}

// 评论分页
const handleCommentPageChange = async (page) => {
  commentPage.value = page
  await fetchComments()
}

// 「查看更多回复」：thread 模式只预览 3 条，逐页拉全量平铺列表按 root_id 归位。
// 固定 pageSize 的单次请求会在评论超过一页时静默丢失回复，这里必须取全。
const loadingMoreReplies = ref([])

const loadMoreReplies = async (rootComment) => {
  const dynamicId = dynamic.value?.id
  if (!dynamicId || !rootComment?.id) return
  if (loadingMoreReplies.value.includes(rootComment.id)) return

  loadingMoreReplies.value = [...loadingMoreReplies.value, rootComment.id]
  try {
    const { results } = await collectAllPages(
      (page) => getDynamicComments(dynamicId, { page, pageSize: 100 }).then(normalizeCollectionResponse),
      { maxPages: 50 }
    )
    if (String(route.params.id) !== String(dynamicId)) return
    const replies = results
      .filter((item) => String(item.root_id) === String(rootComment.id))
      .map(hydrateCurrentUserAvatar)
    const target = commentList.value.find((item) => String(item.id) === String(rootComment.id))
    if (target) target.replies_preview = replies
    else message.error(t('detail.replyLoadFailed'))
  } catch (error) {
    if (String(route.params.id) !== String(dynamicId)) return
    console.error('回复加载失败:', error)
    message.error(t('detail.replyLoadFailed'))
  } finally {
    loadingMoreReplies.value = loadingMoreReplies.value.filter((id) => String(id) !== String(rootComment.id))
  }
}

const isNotFoundError = (error) => {
  const status = error?.status ?? error?.response?.status ?? error?.code
  return Number(status) === 404
}

const fetchDynamicDetail = async (requestedId = route.params.id) => {
  const dynamicId = String(requestedId || '')
  const requestSequence = ++detailRequestSequence

  dynamic.value = null
  unavailableMediaUrls.value = new Set()
  detailErrorKind.value = ''
  translationState.value = { status: 'idle', data: null }
  commentList.value = []
  commentTotal.value = 0
  commentPage.value = 1
  adjacent.value = { prev: null, next: null }
  related.value = []
  seriesNav.value = null

  try {
    loading.value = true
    appStore.startLoading(t('detail.loadArticleLoading'))

    if (!dynamicId) {
      const error = new Error(t('detail.missingArticleId'))
      error.status = 404
      throw error
    }

    const response = await getBlogDynamicDetail(dynamicId)
    if (requestSequence !== detailRequestSequence) return

    if (response?.code !== 200 || !response.data) {
      const error = new Error(response?.message || t('detail.loadArticleFailed'))
      error.status = Number(response?.code) || 0
      throw error
    }

    dynamic.value = response.data
    document.title = `${dynamic.value.title}｜${isLightContext.value ? t('nav.light') : t('nav.book')}｜${t('common.siteName')}`
    applyArticleSeoMeta({
      title: dynamic.value.title,
      description: excerptFromMarkdown(dynamic.value.content),
      path: `/blog/dynamics/${dynamicId}`,
      publishedAt: dynamic.value.created_at
    })
    const textLength = String(dynamic.value.content || '').replace(/\s+/g, '').length
    readingMinutes.value = Math.max(1, Math.ceil(textLength / 450))
    await syncArticleNavigation()
    void fetchSeriesContext(dynamicId)
    await hydrateLazyMedia()
    if (requestSequence !== detailRequestSequence) return

    // 浏览量和评论是附加信息，失败时不阻断正文展示。
    void Promise.allSettled([
      increaseDynamicView(dynamicId),
      fetchComments(dynamicId),
      fetchAdjacent(dynamicId),
      fetchRelated(dynamicId, dynamic.value?.tags)
    ])
  } catch (error) {
    if (requestSequence !== detailRequestSequence) return
    console.error('获取文章详情失败:', error)
    detailErrorKind.value = isNotFoundError(error) ? 'not-found' : 'load-error'
    appStore.setLoadingError(
      detailErrorKind.value === 'not-found' ? t('detail.articleNotFound') : t('detail.articleLoadFailed')
    )
  } finally {
    if (requestSequence !== detailRequestSequence) return
    loading.value = false
    appStore.endLoading()
    // The article DOM is created only after the loading branch is removed.
    // Sync headings on the next tick so the desktop/mobile TOC is populated.
    void syncArticleNavigation()
  }
}

watch(() => route.params.id, (nextId, previousId) => {
  if (nextId && nextId !== previousId) {
    imageViewer.open = false
    seriesNav.value = null
    fetchDynamicDetail(nextId)
  }
})

// 语言切换或换文章后拉取对应译文；中文始终读原文，接口失败回退原文并提示可重试
let translationRequestSequence = 0
async function fetchTranslation() {
  if (!dynamic.value || isZhLocale.value) return
  const dynamicId = dynamic.value.id
  const requestSequence = ++translationRequestSequence
  translationState.value = { status: 'loading', data: null }
  try {
    const response = await getDynamicTranslation(dynamicId, currentLocale.value)
    if (requestSequence !== translationRequestSequence) return
    if (response?.code === 200 && response.data) {
      translationState.value = { status: 'ready', data: response.data }
      document.title = `${response.data.title}｜${isLightContext.value ? t('nav.light') : t('nav.book')}｜${t('common.siteName')}`
    } else {
      translationState.value = { status: 'failed', data: null }
    }
  } catch (error) {
    if (requestSequence !== translationRequestSequence) return
    console.error('获取文章翻译失败:', error)
    translationState.value = { status: 'failed', data: null }
  }
}

watch([currentLocale, () => dynamic.value?.id], () => {
  if (!dynamic.value) return
  if (isZhLocale.value) {
    translationState.value = { status: 'idle', data: null }
    document.title = `${dynamic.value.title}｜${isLightContext.value ? t('nav.light') : t('nav.book')}｜${t('common.siteName')}`
    return
  }
  fetchTranslation()
})

watch(renderedArticleContent, () => {
  // 译文替换正文后重新收集标题/图片/代码块，刷新目录与查看器
  if (dynamic.value) void syncArticleNavigation()
})

onMounted(() => {
  resetArticleScrollPosition()
  fetchDynamicDetail(route.params.id)
})
onMounted(() => {
  window.addEventListener('scroll', updateReadingProgress, { passive: true })
  window.addEventListener('resize', updateReadingProgress)
})
onBeforeUnmount(() => {
  stopHeadingObserver()
  stopHeadingObserver = () => {}
  window.removeEventListener('scroll', updateReadingProgress)
  window.removeEventListener('resize', updateReadingProgress)
  // 试运行/预览挂在 window 上的监听器与 iframe 必须随页面卸载释放
  disposeCodeBlockInteractions(articleBodyRef.value)
})
</script>

<style scoped>
/* 机翻状态横幅：中文原文不显示；loading/failed/ready 三态 */
.mt-banner { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; margin-top: 14px; padding: 9px 14px; border: 1px solid #ead8c7; border-radius: 12px; background: rgb(255 250 242 / 88%); font-size: 12.5px; }
.mt-banner__badge { flex: 0 0 auto; padding: 2px 9px; border-radius: 999px; background: #f7e2cf; color: #a44e25; font-size: 11px; font-weight: 750; }
.mt-banner__text { color: #7d695c; }
.mt-banner__retry { border: 0; padding: 0; background: none; color: #b85e2d; font-size: 12.5px; font-weight: 700; cursor: pointer; text-decoration: underline; }
.mt-banner--loading .mt-banner__badge { animation: mt-pulse 1.4s ease-in-out infinite; }
.mt-banner--failed { border-color: #e8c9c2; }
.mt-banner--failed .mt-banner__badge { background: #f6ded9; color: #9c3d2e; }
@keyframes mt-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .55; } }
.dynamic-detail-container {
  width: 100%;
  margin: 0;
  padding: 0;
  background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  position: relative;
  z-index: 1;
}

.loading-state,
.error-state {
  text-align: center;
  padding: 3rem;
  color: #666;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.dynamic-content {
  width: 100%;
  max-width: 1040px;
  margin: 0 auto;
  padding: 0 2.5rem 30px;
  flex: 1;
  display: flex;
  flex-direction: column;
  position: relative;
  z-index: 2;
}

.dynamic-header {
  margin: 2rem 0 3rem;
  padding: 2.5rem;
  background: rgba(255, 255, 255, 0.9);
  border-radius: 20px;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
  position: relative;
  overflow: hidden;
  backdrop-filter: blur(10px);
  border: 1px solid rgba(226, 232, 240, 0.8);
}

.dynamic-header::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, 
    rgba(79, 70, 229, 0.05) 0%,
    rgba(124, 58, 237, 0.05) 50%,
    rgba(219, 39, 119, 0.05) 100%
  );
  z-index: 0;
}

.dynamic-title {
  font-size: 2.2em;
  font-weight: 700;
  color: #1e293b;
  margin-bottom: 1.5rem;
  line-height: 1.3;
  position: relative;
  z-index: 1;
  background: linear-gradient(90deg, #1e293b, #334155);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.dynamic-meta {
  display: flex;
  align-items: center;
  gap: 1.5rem;
  color: #64748b;
  font-size: 0.95em;
  flex-wrap: wrap;
  position: relative;
  z-index: 1;
}

.dynamic-meta span {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.dynamic-body {
  width: min(100%, var(--reading-width));
  margin-inline: auto;
  margin-bottom: 3rem;
  padding: clamp(24px, 5vw, 54px);
  background: var(--blog-paper);
  border-radius: 18px;
  box-shadow: 0 18px 50px rgb(92 65 37 / 9%);
  line-height: 1.9;
  color: var(--blog-reading-text);
  position: relative;
  z-index: 2;
  backdrop-filter: blur(10px);
  border: 1px solid var(--blog-line);
}

.dynamic-footer {
  width: min(100%, var(--reading-width));
  margin-inline: auto;
  border-top: 1px solid #eee;
  padding-top: 1.5rem;
  margin-top: 2rem;
}

.learn-in-tools {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 16px;
  border: 1px solid var(--blog-line);
  border-radius: 999px;
  background: rgb(255 253 248 / 84%);
  color: var(--blog-accent-strong);
  font-size: 13px;
  font-weight: 650;
  margin-bottom: 14px;
  transition: border-color 0.28s, background-color 0.28s;
}
.learn-in-tools:hover {
  border-color: var(--blog-accent);
  background: rgb(200 111 55 / 8%);
}

/* 附件区：正文之后、标签之前。图片/音视频不算附件，这里只放可下载的文件。 */
.dynamic-attachments {
  margin: 30px 0 6px;
  padding: 18px;
  border: 1px solid var(--article-line, var(--blog-line, #e9e3d8));
  border-radius: 16px;
  background: rgb(255 253 248 / 72%);
}

.dynamic-attachments__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 12px;
  color: var(--article-ink, var(--blog-text, #17263d));
  font-size: 13px;
  font-weight: 750;
  letter-spacing: 0.12em;
}

.dynamic-attachments__title span {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgb(200 111 55 / 10%);
  color: var(--blog-accent, #c86f37);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.dynamic-attachments__list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dynamic-attachment {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--article-line, var(--blog-line, #e9e3d8));
  border-radius: 12px;
  background: var(--article-paper, var(--blog-paper, #fffaf2));
  transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}

.dynamic-attachment:hover {
  border-color: rgb(200 111 55 / 38%);
  box-shadow: 0 10px 24px rgb(88 65 37 / 8%);
  transform: translateY(-1px);
}

.dynamic-attachment__icon {
  display: grid;
  flex: 0 0 38px;
  width: 38px;
  height: 38px;
  place-items: center;
  border-radius: 10px;
  background: rgb(200 111 55 / 9%);
  color: var(--blog-accent, #c86f37);
  font-size: 17px;
}

.dynamic-attachment__body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.dynamic-attachment__name {
  overflow: hidden;
  color: var(--article-ink, var(--blog-text, #17263d));
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dynamic-attachment__meta {
  color: var(--article-muted, var(--blog-text-muted, #7a746a));
  font-size: 11px;
  letter-spacing: 0.02em;
}

.dynamic-attachment__action {
  flex: none;
  margin-left: 8px;
  padding: 6px 13px;
  border: 1px solid rgb(200 111 55 / 32%);
  border-radius: 999px;
  color: var(--blog-accent-strong, #a64e23);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}

.dynamic-attachment__action:hover,
.dynamic-attachment__action:focus-visible {
  border-color: var(--blog-accent, #c86f37);
  background: var(--blog-accent, #c86f37);
  color: #fffaf2;
  outline: none;
}

.dynamic-body img,
.dynamic-media__image {
  cursor: zoom-in;
}

.dynamic-body img:focus-visible,
.dynamic-media__image:focus-visible {
  outline: 2px solid var(--blog-accent, #c86f37);
  outline-offset: 3px;
}

.dynamic-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.tag-label {
  color: #666;
}

.tag-item {
  display: inline-block;
  padding: 0.2rem 0.8rem;
  background-color: #f3f4f6;
  color: #4b5563;
  border-radius: 9999px;
  font-size: 0.9rem;
  text-decoration: none;
  transition: all 0.2s;
  position: relative;
  z-index: 3;
}

.tag-item:hover {
  background-color: #e5e7eb;
  color: #1f2937;
}

/* Markdown 样式优化 */
:deep(.markdown-body) {
  font-family: "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
  font-size: 18px;
  line-height: 1.9;
  color: var(--blog-reading-text);
  word-wrap: break-word;
  padding: 0;
  width: min(100%, var(--reading-width));
  max-width: 100%;
  box-sizing: border-box;
  position: relative;
  z-index: 2;
}

/* 阅读区水平内边距为 0：正文、图片、代码窗口、表格统一撑满同一宽度，
   卡片自身的 52px 内边距负责留白 */

:deep(.markdown-body h1),
:deep(.markdown-body h2),
:deep(.markdown-body h3),
:deep(.markdown-body h4),
:deep(.markdown-body h5),
:deep(.markdown-body h6) {
  margin-top: 2rem;
  margin-bottom: 1rem;
  font-weight: 600;
  line-height: 1.25;
  color: #1e293b;
  position: relative;
  padding-left: 1rem;
}

:deep(.markdown-body h1) {
  font-size: 1.8em;
  border-bottom: 2px solid #e2e8f0;
  padding-bottom: 0.5rem;
}

:deep(.markdown-body h2) {
  font-size: 1.5em;
  border-bottom: 1px solid #e2e8f0;
  padding-bottom: 0.3rem;
}

:deep(.markdown-body h3) {
  font-size: 1.25em;
}

:deep(.markdown-body p) {
  margin-top: 0;
  margin-bottom: 1.35em;
  color: var(--blog-reading-text);
}

:deep(.markdown-body code) {
  padding: 0.2em 0.4em;
  margin: 0;
  font-size: 85%;
  background-color: rgba(79, 70, 229, 0.1);
  border-radius: 6px;
  font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
  color: #4f46e5;
}

:deep(.markdown-body .blog-code-window .blog-code-content code) {
  background: transparent;
  padding: 28px 24px;
  font: var(--blog-code-font-size, 13.5px)/var(--blog-code-line-height, 1.75) ui-monospace, SFMono-Regular, Menlo, monospace;
}

:deep(.markdown-body .blog-code-window .blog-code-lines) {
  font: var(--blog-code-font-size, 13.5px)/var(--blog-code-line-height, 1.75) ui-monospace, SFMono-Regular, Menlo, monospace;
}

:deep(.markdown-body pre:not(.blog-code-window)) {
  margin: 1.5rem 0;
  padding: 1.5rem;
  overflow: auto;
  font-size: 75%;
  line-height: 1.45;
  background-color: #1e293b;
  border-radius: 12px;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

:deep(.markdown-body pre:not(.blog-code-window) code) {
  padding: 0;
  margin: 0;
  font-size: 100%;
  word-break: normal;
  white-space: pre;
  background: transparent;
  border: 0;
  color: #e2e8f0;
}

:deep(.markdown-body blockquote) {
  padding: 1rem 1.5rem;
  color: #64748b;
  border-left: 4px solid #4f46e5;
  background: rgba(79, 70, 229, 0.05);
  border-radius: 0 8px 8px 0;
  margin: 1.5rem 0;
}

:deep(.markdown-body img) {
  display: block;
  width: auto;
  max-width: 100%;
  height: auto;
  /* 竖版截图不再一张占满整屏，宽图仍按容器宽度铺满 */
  max-height: min(78vh, 820px);
  margin: 1.5rem auto;
  border-radius: 12px;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

/* 顶层独立图片与代码窗口同宽：铺满撑出后的容器，不再做竖版限高 */
:deep(.markdown-body > .blog-image-block) {
  margin-block: 1.5rem;
}

:deep(.markdown-body > .blog-image-block > img) {
  width: 100%;
  max-height: none;
  margin: 0;
}

:deep(.markdown-body table) {
  width: 100%;
  margin: 1.75rem 0;
  border-collapse: separate;
  border-spacing: 0;
  border: 1px solid #d9dfe9;
  border-radius: 12px;
  overflow: hidden;
  background: #fff;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06), 0 6px 18px rgba(15, 23, 42, 0.08);
  font-size: 0.95em;
}

:deep(.markdown-body table th),
:deep(.markdown-body table td) {
  padding: 0.8rem 1.1rem;
  border: 0;
  border-bottom: 1px solid #eef1f5;
  text-align: left;
  vertical-align: top;
}

:deep(.markdown-body table th:not(:first-child)),
:deep(.markdown-body table td:not(:first-child)) {
  border-left: 1px solid #dde3ec;
}

:deep(.markdown-body table th) {
  background-color: #1e293b;
  color: #f8fafc;
  font-weight: 600;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

:deep(.markdown-body table thead tr) {
  background-color: #1e293b;
}

:deep(.markdown-body table tbody tr:nth-child(even)) {
  background-color: #f4f6fa;
}

:deep(.markdown-body table tbody tr) {
  transition: background-color 0.15s ease;
}

:deep(.markdown-body table tbody tr:hover) {
  background-color: #e9eef6;
}

:deep(.markdown-body table tbody tr:last-child td) {
  border-bottom: 0;
}

/* 表格横向滚动容器：宽表格在卡片内滚动，不再溢出卡片 */
:deep(.blog-table-wrap) {
  position: relative;
}

:deep(.blog-table-scroll) {
  overflow-x: auto;
}

:deep(.markdown-body ul),
:deep(.markdown-body ol) {
  padding-left: 2rem;
  margin: 1.5rem 0;
}

:deep(.markdown-body li) {
  margin: 0.5rem 0;
  color: #334155;
}

:deep(.markdown-body hr) {
  height: 1px;
  padding: 0;
  margin: 2rem 0;
  background: linear-gradient(to right, transparent, #e2e8f0, transparent);
  border: 0;
}

/* 响应式布局优化 */
@media screen and (min-width: 768px) {
  .dynamic-content {
    padding: 0 30px 40px;
  }

  .dynamic-header {
    padding: 3rem;
  }

  .dynamic-title {
    font-size: 2.5em;
  }
}

@media screen and (min-width: 1200px) {
  .dynamic-content {
    padding: 0 40px 40px;
  }

  .dynamic-header {
    padding: 3.5rem;
  }

  .dynamic-title {
    font-size: 2.8em;
  }
}

@media screen and (max-width: 767px) {
  .dynamic-header {
    padding: 1.5rem;
    margin: 1rem 0 2rem;
  }

  .dynamic-title {
    font-size: 1.8em;
  }

  .dynamic-meta {
    gap: 1rem;
  }

  .dynamic-content {
    padding: 0 1.5rem 20px;
  }

  .dynamic-body {
    padding: 1.5rem;
  }

    :deep(.markdown-body) {
      padding: 0;
      font-size: 16px;
  }
}

/* 代码高亮样式优化 */
:deep(.hljs) {
  display: block;
  overflow-x: auto;
  padding: 0.5em;
  color: #24292e;
  background: #f6f8fa;
}

:deep(.hljs-comment),
:deep(.hljs-quote) {
  color: #6a737d;
  font-style: italic;
}

:deep(.hljs-keyword),
:deep(.hljs-selector-tag),
:deep(.hljs-subst) {
  color: #d73a49;
}

:deep(.hljs-literal),
:deep(.hljs-number),
:deep(.hljs-tag .hljs-attr),
:deep(.hljs-template-variable),
:deep(.hljs-variable) {
  color: #005cc5;
}

:deep(.hljs-string),
:deep(.hljs-doctag) {
  color: #1890ff;
}

:deep(.hljs-title),
:deep(.hljs-section),
:deep(.hljs-selector-id) {
  color: #6f42c1;
  font-weight: bold;
}

:deep(.hljs-subst) {
  font-weight: normal;
}

:deep(.hljs-type),
:deep(.hljs-class .hljs-title) {
  color: #6f42c1;
  font-weight: bold;
}

:deep(.hljs-tag),
:deep(.hljs-name),
:deep(.hljs-attribute) {
  color: #22863a;
  font-weight: normal;
}

:deep(.hljs-regexp),
:deep(.hljs-link) {
  color: #1890ff;
}

:deep(.hljs-symbol),
:deep(.hljs-bullet) {
  color: #005cc5;
}

:deep(.hljs-built_in),
:deep(.hljs-builtin-name) {
  color: #6f42c1;
}

:deep(.hljs-meta) {
  color: #6a737d;
  font-weight: bold;
}

:deep(.hljs-deletion) {
  background: #ffeef0;
}

:deep(.hljs-addition) {
  background: #e6ffed;
}

:deep(.hljs-emphasis) {
  font-style: italic;
}

:deep(.hljs-strong) {
  font-weight: bold;
}

/* 评论区域样式 */
.comment-section {
  width: 100%;
  margin: 46px 0 0;
  padding: 42px clamp(28px, 5vw, 62px) 0;
  border-top: 1px solid var(--article-line, #e9e3d8);
  background: transparent;
  border-radius: 0;
  box-shadow: none;
  box-sizing: border-box;
}

.comment-header {
  margin-bottom: 20px;
  border-bottom: 1px solid #f0f0f0;
  padding-bottom: 10px;
}

.comment-header h3 {
  margin: 0;
  font-size: 18px;
  color: #333;
}

.comment-form {
  margin-bottom: 30px;
}

.comment-list {
  margin-bottom: 20px;
}

.comment-item {
  padding: 15px 0;
  border-bottom: 1px solid #f0f0f0;
}

.comment-user {
  display: flex;
  align-items: center;
  margin-bottom: 8px;
}

.comment-user .nickname {
  margin-left: 8px;
  font-weight: 500;
  color: #333;
}

.comment-user .time {
  margin-left: 12px;
  color: #999;
  font-size: 12px;
}

.comment-content {
  color: var(--blog-comment-text);
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.no-comments {
  text-align: center;
  color: #999;
  padding: 20px 0;
}

.reply-editor {
  display: grid;
  gap: 12px;
  margin-top: 22px;
  padding: 18px;
  border: 1px solid var(--article-line);
  border-radius: 16px;
  background: #fcf7ef;
}

.reply-editor--inline {
  margin: 12px 0 4px 44px;
}

.reply-editor__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--article-muted);
  font-size: 13px;
  line-height: 1.5;
}

.reply-editor__cancel {
  margin-left: auto;
  padding: 6px 10px;
  border: 1px solid #e4cdb8;
  border-radius: 999px;
  background: #fffaf3;
  color: #9b5e2f;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  transition: background-color .2s ease, border-color .2s ease, color .2s ease, box-shadow .2s ease;
}

.reply-editor__cancel:hover,
.reply-editor__cancel:focus-visible {
  background: #f1e2d1;
  border-color: #d9ae88;
  color: #9b5e2f;
  box-shadow: 0 3px 10px rgb(155 94 47 / 10%);
}

.reply-editor > :deep(.ant-btn) {
  justify-self: start;
  border-radius: 10px;
  border-color: #a96436;
  background: #a96436;
  box-shadow: none;
}

    .comment-pagination {
      text-align: center;
      margin-top: 20px;
    }

    .article-reading-shell {
      --article-ink: #17263d;
      --article-muted: #718096;
      --article-paper: #fffdf8;
      --article-line: #e9e3d8;
      --article-main-width: 840px;
      --article-shell-width: 1120px;
      /* --reading-offset 由 .blog-shell 统一定义（--header-height + 20px = 96px），
         这里只继承它：原生锚点的 scroll-margin-top 与脚本 getReadingOffset() 同源。 */
      width: min(var(--article-shell-width), calc(100% - 32px));
      margin: 0 auto;
      padding: 0 0 72px;
      color: var(--article-ink);
      position: relative;
    }

    /* 传送到 body 的进度条：压住导航遮罩带（--z-progress 120 > --z-header 100） */
    .reading-progress {
      position: fixed;
      inset: 0 0 auto;
      z-index: var(--z-progress);
      height: 3px;
      background: rgb(226 232 240 / 40%);
    }

    .reading-progress span {
      display: block;
      height: 100%;
      background: linear-gradient(90deg, #d98b38, #2a7180);
      transition: width .18s ease-out;
    }

    .article-header {
      width: var(--article-main-width);
      max-width: 100%;
      margin: clamp(34px, 6vw, 68px) 0 36px;
      padding: clamp(26px, 4vw, 52px);
      border: 1px solid var(--article-line);
      border-radius: 28px;
      background:
        radial-gradient(circle at 90% 0%, rgb(42 113 128 / 13%), transparent 34%),
        linear-gradient(135deg, #fffdf8, #f7efe4);
      box-shadow: 0 26px 70px rgb(88 65 37 / 12%);
      animation: article-enter .6s ease both;
    }

    .article-origin {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--article-muted, #64748b);
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      transition: color .2s ease;
    }

    .article-origin:hover { color: var(--blog-accent); }

    .article-header .dynamic-title {
      margin: 18px 0 16px;
      color: var(--article-ink);
      font-size: clamp(2rem, 4vw, 3.7rem);
      font-weight: 780;
      letter-spacing: -.055em;
      line-height: 1.04;
      text-shadow: none;
      background: none;
      -webkit-text-fill-color: currentColor;
    }

    .article-summary {
      max-width: 680px;
      margin: 0 0 24px;
      color: #536277;
      font-size: clamp(1rem, 2vw, 1.15rem);
      line-height: 1.75;
    }

    .article-header .dynamic-meta {
      gap: 8px;
      color: var(--article-muted, #64748b);
      font-size: 13px;
    }

    .article-header .dynamic-meta span {
      padding: 7px 11px;
      border: 1px solid rgb(127 147 151 / 22%);
      border-radius: 999px;
      background: rgb(255 255 255 / 62%);
    }

    .article-series {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px 22px;
      width: var(--article-main-width);
      max-width: 100%;
      /* 与 article-header / article-content-card 同一列对齐：
         auto 居中会让右侧"系列下一篇"压进固定目录导轨 */
      margin: -10px 0 26px;
      padding: 14px 18px;
      border: 1px solid var(--article-line);
      border-radius: 18px;
      background: rgb(255 253 248 / 66%);
      box-shadow: 0 12px 32px rgb(88 65 37 / 6%);
      backdrop-filter: blur(10px);
    }

    .article-series__title {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      min-width: 0;
      color: var(--article-ink);
      text-decoration: none;
    }

    .article-series__eyebrow {
      color: var(--blog-accent);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: .18em;
      text-transform: uppercase;
    }

    .article-series__title strong {
      font-size: 14px;
      font-weight: 650;
      overflow-wrap: anywhere;
    }

    .article-series__title:hover strong { color: var(--blog-accent); }

    .article-series__position {
      padding: 3px 9px;
      border-radius: 999px;
      background: rgb(42 113 128 / 9%);
      color: #3f6970;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .article-series__pager {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 20px;
      min-width: 0;
    }

    .article-series__link {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-width: 250px;
      color: var(--article-muted, #64748b);
      text-decoration: none;
    }

    .article-series__link--next { text-align: right; }

    .article-series__direction {
      color: var(--blog-accent);
      font-size: 10px;
      font-weight: 650;
      letter-spacing: .04em;
      white-space: nowrap;
    }

    .article-series__name {
      overflow: hidden;
      font-size: 12px;
      line-height: 1.45;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .article-series__link:hover .article-series__name { color: var(--article-ink); }

    .article-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-items: start;
      width: 100%;
    }

    .article-layout--without-toc {
      width: 100%;
    }

    .article-content-card {
      width: var(--article-main-width);
      max-width: 100%;
      padding: clamp(30px, 4vw, 52px);
      border: 1px solid var(--article-line);
      border-radius: 28px;
      background: var(--article-paper);
      box-shadow: 0 26px 70px rgb(88 65 37 / 10%);
      box-sizing: border-box;
    }

    .article-main-column { min-width: 0; }

    /*
     * 附件图片的「汇总」展示：多张图排成自适应网格，单张图按原始比例居中，
     * 不再塞进固定的 16:9 深蓝框里（竖图此前会被左右两条黑边包住）。
     */
    .dynamic-media {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
      align-items: start;
      gap: 14px;
      margin-bottom: 22px;
      padding: 14px;
      border: 1px solid var(--article-line);
      border-radius: 18px;
      background: rgb(255 255 255 / 58%);
    }

    .dynamic-media:has(.dynamic-media__image:only-child),
    .dynamic-media:has(.dynamic-media__video:only-child) {
      padding: 0;
      border: 0;
      background: none;
    }

    .dynamic-media__image {
      display: block;
      width: auto;
      max-width: 100%;
      height: auto;
      max-height: min(62vh, 560px);
      margin-inline: auto;
      object-fit: contain;
      border: 1px solid var(--article-line);
      border-radius: 14px;
      background: #fff;
      box-shadow: 0 12px 32px rgb(88 65 37 / 8%);
    }

    .dynamic-media__video {
      display: block;
      width: 100%;
      aspect-ratio: 16 / 9;
      object-fit: contain;
      max-height: min(68vh, 680px);
      border: 1px solid var(--article-line);
      border-radius: 18px;
      background: #10243a;
      box-shadow: 0 20px 52px rgb(88 65 37 / 9%);
    }

    .dynamic-media__audio { width: 100%; }

    .dynamic-media__file,
    .media-unavailable {
      padding: 14px;
      border: 1px dashed var(--article-line);
      border-radius: 10px;
      color: var(--article-muted);
    }

    .article-main-column .dynamic-body {
      width: 100%;
      margin: 0;
      /* 水平内边距为 0：正文与代码窗口、表格、图片同宽对齐 */
      padding: clamp(28px, 5vw, 62px) 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
    }

    .article-main-column .dynamic-footer {
      width: 100%;
      margin-top: 22px;
      border-top-color: var(--article-line);
    }

    .article-adjacent {
      display: grid;
      width: 100%;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      margin: 28px 0 0;
    }

    .article-adjacent__item {
      position: relative;
      display: flex;
      min-height: 126px;
      flex-direction: column;
      justify-content: center;
      overflow: hidden;
      padding: 17px 20px;
      border: 1px solid var(--article-line);
      border-radius: 18px;
      background: var(--article-paper);
      box-shadow: 0 14px 38px rgb(88 65 37 / 8%);
      color: var(--article-ink);
      text-decoration: none;
      transition: transform .24s ease, border-color .24s ease, box-shadow .24s ease;
    }

    .article-adjacent__item--next { align-items: flex-end; text-align: right; }
    .article-adjacent__item--spacer { pointer-events: none; box-shadow: none; opacity: 0; }

    .article-adjacent__item:hover,
    .article-adjacent__item:focus-visible {
      border-color: #d98b38;
      box-shadow: 0 18px 42px rgb(88 65 37 / 13%);
      transform: translateY(-3px);
    }

    .article-adjacent__direction {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 10px;
      color: #a66b28;
      font-size: 11px;
      font-weight: 750;
      letter-spacing: .1em;
    }

    .article-adjacent__item--next .article-adjacent__direction { justify-content: flex-end; }
    .article-adjacent__item strong {
      display: -webkit-box;
      max-width: 100%;
      overflow: hidden;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -.015em;
      line-height: 1.45;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }

    .article-adjacent__item small {
      margin-top: 9px;
      color: var(--article-muted);
      font-size: 12px;
    }

    .article-related {
      margin-top: 20px;
      padding-top: 18px;
      border-top: 1px dashed var(--article-line);
      display: grid;
      gap: 10px;
    }

    .article-related__title {
      margin: 0;
      color: var(--blog-accent);
      font-size: 11px;
      font-weight: 750;
      letter-spacing: .12em;
      text-transform: uppercase;
    }

    .article-related__item {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 14px;
      padding: 10px 14px;
      border: 1px solid var(--article-line);
      border-radius: 12px;
      background: rgb(255 253 248 / 60%);
      color: var(--article-ink);
      text-decoration: none;
      transition: border-color .2s ease, transform .2s ease;
    }

    .article-related__item:hover { border-color: #d98b38; transform: translateY(-2px); }
    .article-related__item strong {
      min-width: 0;
      overflow: hidden;
      font-size: 14px;
      font-weight: 650;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .article-related__item small { flex: none; color: var(--article-muted); font-size: 12px; }

    .article-side-column {
      position: fixed;
      /* 固定的目录导轨：在正文之上但在导航之下（--z-sticky 20 < --z-header 100）；
         --reading-offset 从 .blog-shell 继承，兜底 96px 只在本页被单独渲染时命中 */
      z-index: var(--z-sticky);
      top: var(--reading-offset, 96px);
      right: max(16px, calc((100vw - var(--article-shell-width)) / 2));
      width: 220px;
      max-height: calc(100vh - 120px);
    }

    @media (max-width: 1280px) {
      .article-layout {
        grid-template-columns: minmax(0, var(--article-main-width));
        justify-content: center;
      }

      .article-header { margin-inline: auto; }

      .article-series { margin-inline: auto; }

      .article-related {
      margin-top: 20px;
      padding-top: 18px;
      border-top: 1px dashed var(--article-line);
      display: grid;
      gap: 10px;
    }

    .article-related__title {
      margin: 0;
      color: var(--blog-accent);
      font-size: 11px;
      font-weight: 750;
      letter-spacing: .12em;
      text-transform: uppercase;
    }

    .article-related__item {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 14px;
      padding: 10px 14px;
      border: 1px solid var(--article-line);
      border-radius: 12px;
      background: rgb(255 253 248 / 60%);
      color: var(--article-ink);
      text-decoration: none;
      transition: border-color .2s ease, transform .2s ease;
    }

    .article-related__item:hover { border-color: #d98b38; transform: translateY(-2px); }
    .article-related__item strong {
      min-width: 0;
      overflow: hidden;
      font-size: 14px;
      font-weight: 650;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .article-related__item small { flex: none; color: var(--article-muted); font-size: 12px; }

    .article-side-column {
        display: none;
      }
    }

    .article-toc {
      position: relative;
      max-height: inherit;
      overflow: auto;
      padding: 0 0 18px 22px;
    }

    .article-toc::before {
      position: absolute;
      inset: 0 auto 18px 0;
      width: 1px;
      background: var(--article-line);
      content: '';
    }

    .article-toc__cursor { display: none; }

    .article-toc__title {
      margin: 8px 0 16px;
      font-size: 18px;
      font-weight: 750;
    }

    .article-toc nav,
    .mobile-toc-list {
      display: grid;
      gap: 4px;
    }

    .article-toc button,
    .mobile-toc-list button {
      position: relative;
      width: 100%;
      padding: 7px 8px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: #748092;
      cursor: pointer;
      font-size: 12px;
      line-height: 1.4;
      text-align: left;
      transition: color .2s ease, background .2s ease;
    }

    .article-toc button:hover,
    .mobile-toc-list button:hover {
      background: #f6eee3;
      color: #a66b28;
    }

    .article-toc button.is-active,
    .mobile-toc-list button.is-active {
      background: #fbf1e4;
      color: #9b5e2f;
      font-weight: 700;
    }

    .article-toc button.is-active::before {
      position: absolute;
      top: 50%;
      left: -22px;
      width: 3px;
      height: 22px;
      border-radius: 999px;
      background: #c66b32;
      box-shadow: 0 0 0 4px rgb(198 107 50 / 10%);
      content: '';
      transform: translateY(-50%);
    }


    .article-toc .toc-level-3,
    .mobile-toc-list .toc-level-3 { padding-left: 20px; }
    .article-toc .toc-level-4,
    .mobile-toc-list .toc-level-4 { padding-left: 32px; font-size: 11px; }

    .toc-empty { color: #9aa5b1; font-size: 12px; }

    .mobile-toc-panel { display: none; }

    .article-main-column :deep(.markdown-body) {
      width: 100%;
      max-width: 100%;
      font-size: clamp(16px, 1.35vw, 18px);
      line-height: 1.95;
      color: var(--article-ink);
    }

    .article-main-column :deep(.markdown-body h1),
    .article-main-column :deep(.markdown-body h2),
    .article-main-column :deep(.markdown-body h3),
    .article-main-column :deep(.markdown-body h4) {
      /* 与 --reading-offset 同源：原生锚点跳转后标题不能被悬浮导航压住 */
      scroll-margin-top: var(--reading-offset, 96px);
      padding-left: 0;
      border: 0;
      color: var(--article-ink);
      letter-spacing: -.025em;
    }

    .article-main-column :deep(.markdown-body h2) {
      margin-top: 2.8em;
      font-size: 1.55em;
    }

    .article-main-column :deep(.markdown-body h3) {
      margin-top: 2.2em;
      font-size: 1.22em;
    }

    .article-main-column :deep(.markdown-body p) { color: #26364d; }
    .article-main-column :deep(.markdown-body a) { color: #176b79; text-underline-offset: 3px; }
    .article-main-column :deep(.markdown-body blockquote) {
      border-left: 3px solid #d98b38;
      background: #fbf3e8;
      color: #596779;
    }
    .article-main-column :deep(.markdown-body table) { border-color: #d8cbaf; box-shadow: 0 1px 3px rgb(88 65 37 / 8%), 0 8px 22px rgb(88 65 37 / 13%); }
    .article-main-column :deep(.markdown-body table th) {
      background: var(--article-ink);
      color: #fffdf8;
    }
    /* 桌面端：普通表格布局 + 可见溢出，sticky 表头才能吸附在视口上（overflow 滚动容器会让 sticky 失效） */
    @media (min-width: 901px) {
      .article-main-column :deep(.markdown-body table) {
        display: table;
        overflow: visible;
      }
      /* 表头不吸顶：吸附时它会悬在表格行之间、和悬浮导航叠在一起，
         看起来像两层标题；让它随表格正常滚走更干净 */
      .article-main-column :deep(.markdown-body table thead th) {
        position: static;
      }
      .article-main-column :deep(.markdown-body table thead th:first-child) { border-top-left-radius: 11px; }
      .article-main-column :deep(.markdown-body table thead th:last-child) { border-top-right-radius: 11px; }
      .article-main-column :deep(.markdown-body table tbody tr:last-child td:first-child) { border-bottom-left-radius: 11px; }
      .article-main-column :deep(.markdown-body table tbody tr:last-child td:last-child) { border-bottom-right-radius: 11px; }
    }
    @media (max-width: 900px) {
      .article-main-column :deep(.markdown-body table) { display: block; overflow-x: auto; }
    }
    .article-main-column :deep(.markdown-body table th) {
      background: var(--article-ink);
      color: #fffdf8;
    }
    .article-main-column :deep(.markdown-body table td) {
      border-bottom-color: #e6d9bd;
      color: #26364d;
    }
    .article-main-column :deep(.markdown-body table th:not(:first-child)) {
      border-left-color: rgb(255 253 248 / 22%);
    }
    .article-main-column :deep(.markdown-body table td:not(:first-child)) {
      border-left: 1px solid #e0d0ae;
    }
    .article-main-column :deep(.markdown-body table tbody tr:nth-child(even)) { background-color: #f6efe0; }
    .article-main-column :deep(.markdown-body table tbody tr:hover) { background-color: #f0e6d0; }
    .article-main-column :deep(.markdown-body img) { display: block; margin-inline: auto; }

    @keyframes article-enter {
      from { opacity: 0; transform: translateY(14px); }
      to { opacity: 1; transform: translateY(0); }
    }

    @media (max-width: 900px) {
      .article-layout { width: 100%; grid-template-columns: minmax(0, 1fr); }
      .article-content-card { width: 100%; padding: 22px 18px; }
      .article-header { width: 100%; }
      .article-related {
      margin-top: 20px;
      padding-top: 18px;
      border-top: 1px dashed var(--article-line);
      display: grid;
      gap: 10px;
    }

    .article-related__title {
      margin: 0;
      color: var(--blog-accent);
      font-size: 11px;
      font-weight: 750;
      letter-spacing: .12em;
      text-transform: uppercase;
    }

    .article-related__item {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 14px;
      padding: 10px 14px;
      border: 1px solid var(--article-line);
      border-radius: 12px;
      background: rgb(255 253 248 / 60%);
      color: var(--article-ink);
      text-decoration: none;
      transition: border-color .2s ease, transform .2s ease;
    }

    .article-related__item:hover { border-color: #d98b38; transform: translateY(-2px); }
    .article-related__item strong {
      min-width: 0;
      overflow: hidden;
      font-size: 14px;
      font-weight: 650;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .article-related__item small { flex: none; color: var(--article-muted); font-size: 12px; }

    .article-side-column { display: none; }
      .mobile-toc-panel {
        display: block;
        margin: 0 auto 20px;
        max-width: 780px;
        border: 1px solid var(--article-line);
        border-radius: 13px;
        background: var(--article-paper);
      }
      .mobile-toc-trigger {
        display: flex;
        width: 100%;
        justify-content: space-between;
        padding: 13px 16px;
        border: 0;
        background: transparent;
        color: var(--article-ink);
        cursor: pointer;
        font-weight: 700;
      }
      .mobile-toc-trigger span:last-child { color: var(--article-muted); font-size: 12px; font-weight: 500; }
      .mobile-toc-list { padding: 0 12px 12px; }
    }

    @media (max-width: 768px) {
      .article-reading-shell { width: min(100% - 20px, 780px); padding-bottom: 36px; }
      .article-header { margin: 24px auto 20px; padding: 25px 20px; border-radius: 20px; }
      .article-header .dynamic-title { font-size: clamp(1.65rem, 8.6vw, 2.6rem); letter-spacing: -.045em; }
      .article-header .dynamic-meta span { padding: 6px 9px; }
      .article-series {
        width: 100%;
        margin: 0 auto 20px;
        padding: 13px 15px;
        border-radius: 16px;
      }
      .article-series__pager {
        flex-direction: column;
        align-items: stretch;
        width: 100%;
        gap: 8px;
      }
      .article-series__link { max-width: 100%; }
      .article-series__link--next { margin-left: 0; text-align: left; }
      .article-series__name { white-space: normal; }
      .article-main-column .dynamic-body { padding: 25px 0; border-radius: 16px; }
      .article-adjacent { grid-template-columns: minmax(0, 1fr); }
      .article-adjacent__item--next { align-items: flex-start; text-align: left; }
      .article-adjacent__item--next .article-adjacent__direction { justify-content: flex-start; }
      .comment-section { width: 100%; padding: 22px 18px; }
      .reply-editor--inline { margin-left: 36px; }
      .comment-form .ant-input, .comment-form .ant-input-affix-wrapper, .comment-form textarea { max-width: 100%; }
    }

    @media (prefers-reduced-motion: reduce) {
      .article-header { animation: none; }
      .reading-progress span, .article-toc button, .mobile-toc-list button { transition: none; }
      html { scroll-behavior: auto; }
    }
</style>
