import { supabase } from './supabase'
import type { EntityValues } from '../components/EntityForm'

const clean = (v: EntityValues) => ({
  name: v.name,
  description: v.description.trim() || null,
})

export async function createProject(orgId: string, v: EntityValues) {
  const { data, error } = await supabase.from('test_projects').insert({ org_id: orgId, ...clean(v), app_url: v.app_url?.trim() || null }).select('id').single()
  return { id: data?.id as string | undefined, error: error?.message ?? null }
}

export async function updateProject(id: string, v: EntityValues) {
  const { error } = await supabase.from('test_projects').update({ ...clean(v), app_url: v.app_url?.trim() || null }).eq('id', id)
  return error?.message ?? null
}

export async function createCycle(orgId: string, projectId: string, v: EntityValues, position: number) {
  const { data, error } = await supabase
    .from('test_cycles')
    .insert({ org_id: orgId, project_id: projectId, position, start_date: v.start_date || null, end_date: v.end_date || null, ...clean(v) })
    .select('id')
    .single()
  return { id: data?.id as string | undefined, error: error?.message ?? null }
}

export async function updateCycle(id: string, v: EntityValues) {
  const { error } = await supabase
    .from('test_cycles')
    .update({ ...clean(v), start_date: v.start_date || null, end_date: v.end_date || null })
    .eq('id', id)
  return error?.message ?? null
}

export async function createScenario(orgId: string, projectId: string, v: EntityValues, position: number) {
  const { data, error } = await supabase
    .from('test_scenarios')
    .insert({ org_id: orgId, project_id: projectId, cycle_id: v.cycle_id || null, position, ...clean(v) })
    .select('id')
    .single()
  return { id: data?.id as string | undefined, error: error?.message ?? null }
}

export async function updateScenario(id: string, v: EntityValues) {
  const { error } = await supabase.from('test_scenarios').update({ ...clean(v), cycle_id: v.cycle_id || null }).eq('id', id)
  return error?.message ?? null
}

export async function deleteRow(table: 'test_projects' | 'test_cycles' | 'test_scenarios', id: string) {
  const { error } = await supabase.from(table).delete().eq('id', id)
  return error?.message ?? null
}
