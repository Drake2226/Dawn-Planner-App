// Task category management. Renames cascade to tasks and deletes reassign
// affected tasks to the Personal category inside a transaction.
import { transaction } from 'src/database/connection'
import * as categoryRepo from 'src/database/repositories/categoryRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'

const CATEGORY_TYPE = 'task'
const FALLBACK_CATEGORY = 'Personal'

function uiRef() {
  return useUiStore(piniaInstance)
}

export async function listTaskCategories() {
  return categoryRepo.listCategories(CATEGORY_TYPE)
}

async function assertUniqueName(name, excludeId = null) {
  const categories = await categoryRepo.listCategories(CATEGORY_TYPE)
  const lower = name.toLowerCase()
  const conflict = categories.find(item =>
    item.name.toLowerCase() === lower && Number(item.id) !== Number(excludeId)
  )
  if (conflict) throw new Error('That category already exists.')
}

export async function createTaskCategory({ name, color = '#FFC9B5', icon = 'folder' } = {}) {
  const cleanName = String(name || '').trim()
  if (!cleanName) throw new Error('Category name is required.')
  await assertUniqueName(cleanName)
  const id = await categoryRepo.createCategory({
    type: CATEGORY_TYPE,
    name: cleanName,
    color: color || '#FFC9B5',
    icon: icon || 'folder'
  })
  uiRef().bump()
  uiRef().notify('Category added')
  return categoryRepo.getCategory(id)
}

export async function renameTaskCategory(id, { name, color, icon } = {}) {
  const category = await categoryRepo.getCategory(id)
  if (!category || category.type !== CATEGORY_TYPE) throw new Error('Category not found.')
  const nextName = String(name ?? category.name).trim()
  if (!nextName) throw new Error('Category name is required.')
  if (nextName.toLowerCase() !== category.name.toLowerCase()) {
    await assertUniqueName(nextName, id)
  }
  const changes = {
    name: nextName,
    color: color || category.color || '#FFC9B5',
    icon: icon || category.icon || 'folder'
  }
  await transaction(async () => {
    await categoryRepo.updateCategory(id, changes)
    if (nextName !== category.name) {
      await taskRepo.renameTaskCategory(category.name, nextName)
    }
  })
  uiRef().bump()
  uiRef().notify('Category updated')
  return categoryRepo.getCategory(id)
}

export async function deleteTaskCategory(id) {
  const category = await categoryRepo.getCategory(id)
  if (!category || category.type !== CATEGORY_TYPE) throw new Error('Category not found.')
  if (Number(category.is_default)) throw new Error('Default categories cannot be deleted.')
  await transaction(async () => {
    await taskRepo.reassignTaskCategory(category.name, FALLBACK_CATEGORY)
    await categoryRepo.deleteCategory(id)
  })
  uiRef().bump()
  uiRef().notify('Category deleted', 'info')
}
