<script setup lang="ts">
import { computed, ref } from 'vue'
import MdiIcon from '../components/common/MdiIcon.vue'
import TagFormModal from '../components/tags/TagFormModal.vue'
import { useTagsStore } from '../stores/tags'
import { useViewAsStore } from '../stores/viewAs'
import { usePopupsStore } from '../stores/popups'
import { t } from '../i18n'
import type { Tag } from '../types/models'

const tags = useTagsStore()
const viewAs = useViewAsStore()
const popups = usePopupsStore()

const readOnly = computed(() => viewAs.isReadOnly)

const showForm = ref(false)
const editingTag = ref<Tag | null>(null)
const showArchived = ref(false)

function openNew() {
  editingTag.value = null
  showForm.value = true
}
function openEdit(tag: Tag) {
  if (readOnly.value) return
  editingTag.value = tag
  showForm.value = true
}
function closeForm() {
  showForm.value = false
}
function handleSaved() {
  showForm.value = false
}
async function handleArchiveToggle() {
  const tag = editingTag.value
  if (!tag) return
  await tags.setArchived(tag.id, !tag.archived)
  showForm.value = false
}
function handleDeleteRequest() {
  const tag = editingTag.value
  if (!tag) return
  showForm.value = false
  popups.confirmDialog({
    title: t('tags.deleteTitle'),
    message: t('tags.deleteMessage', { name: tag.name }),
    confirmLabel: t('common.delete'),
    danger: true,
    onConfirm: async () => {
      await tags.remove(tag.id)
      popups.closeConfirm()
    },
  })
}
</script>

<template>
  <div class="view">
    <div>
      <h1 class="page-title">{{ t('tags.title') }}</h1>
    </div>
    <div class="view-scroll">
      <div class="view-scroll-content">
        <p class="page-intro">{{ t('tags.hint') }}</p>

        <button v-if="!readOnly" class="btn btn-primary btn-block" @click="openNew">
          <MdiIcon name="mdiPlus" :size="18" />
          {{ t('tags.addTag') }}
        </button>

        <ul v-if="tags.active.length" class="tag-list">
          <li v-for="tg in tags.active" :key="tg.id" class="tag-row" @click="openEdit(tg)">
            <span class="dot" :style="{ background: tg.color }" />
            <span class="tag-name">{{ tg.name }}</span>
            <MdiIcon v-if="!readOnly" name="mdiChevronRight" :size="18" color="var(--text-muted)" />
          </li>
        </ul>
        <p v-else-if="!tags.archived.length" class="empty">{{ t('tags.empty') }}</p>

        <div v-if="tags.archived.length" class="archived-section">
          <button class="archived-toggle" @click="showArchived = !showArchived">
            <MdiIcon :name="showArchived ? 'mdiChevronUp' : 'mdiChevronDown'" :size="18" />
            {{ t('tags.archivedToggle', { count: tags.archived.length }) }}
          </button>
          <ul v-if="showArchived" class="tag-list">
            <li v-for="tg in tags.archived" :key="tg.id" class="tag-row archived" @click="openEdit(tg)">
              <span class="dot" :style="{ background: tg.color }" />
              <span class="tag-name">{{ tg.name }}</span>
              <MdiIcon v-if="!readOnly" name="mdiChevronRight" :size="18" color="var(--text-muted)" />
            </li>
          </ul>
        </div>
      </div>
    </div>
  </div>

  <TagFormModal :open="showForm" :tag="editingTag" @close="closeForm" @saved="handleSaved" @deleted="handleDeleteRequest" @archived="handleArchiveToggle" />
</template>

<style lang="scss" scoped>
/* .page-title, .page-intro, .empty, .archived-* are global (styles/_content.scss). */
.tag-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tag-row {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--surface);
  border-radius: var(--radius-md);
  padding: 12px 14px;
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  @include transition(transform);
}
.tag-row:active {
  transform: scale(var(--press-scale));
}
.tag-row.archived {
  opacity: 0.6;
}
.dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  flex-shrink: 0;
}
.tag-name {
  flex: 1;
  min-width: 0;
  font-size: var(--fs-callout);
  font-weight: 600;
  @include lineClamp(1);
}
</style>

