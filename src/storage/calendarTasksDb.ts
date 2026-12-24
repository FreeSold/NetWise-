import * as FileSystem from "expo-file-system";
import { decryptJson, encryptJson, getEncryptionKey } from "../security/appSecurity";
import { getDocumentFileUri, writeUtf8Atomically } from "./atomicDocumentFileWrite";

export type PlannerTask = {
  id: string;
  title: string;
  date: string;
  time?: string;
  notes: string;
  done: boolean;
  createdAt: number;
};

const filename = "calendar_tasks.enc.json";
let pending = Promise.resolve();

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function validate(tasks: PlannerTask[]) {
  if (!Array.isArray(tasks) || !tasks.every(task =>
    task && typeof task.id === "string" && task.id && typeof task.title === "string" && task.title.trim() &&
    isValidDate(task.date) && (task.time == null || /^([01]\d|2[0-3]):[0-5]\d$/.test(task.time)) &&
    typeof task.notes === "string" && typeof task.done === "boolean" && Number.isFinite(task.createdAt)
  ) || new Set(tasks.map(task => task.id)).size !== tasks.length) {
    throw new Error("待办数据格式异常，已停止写入");
  }
}

async function readTasks(): Promise<PlannerTask[]> {
  const uri = getDocumentFileUri(filename);
  if (!(await FileSystem.getInfoAsync(uri)).exists) return [];
  const tasks = decryptJson<PlannerTask[]>(await FileSystem.readAsStringAsync(uri), await getEncryptionKey());
  validate(tasks);
  return tasks;
}

async function writeTasks(tasks: PlannerTask[]) {
  validate(tasks);
  await writeUtf8Atomically(filename, encryptJson(tasks, await getEncryptionKey()));
}

export async function queryPlannerTasks(): Promise<PlannerTask[]> {
  await pending;
  return readTasks();
}

export function savePlannerTask(task: PlannerTask): Promise<PlannerTask[]> {
  const work = pending.then(async () => {
    const tasks = await readTasks();
    const index = tasks.findIndex(item => item.id === task.id);
    if (index < 0) tasks.unshift(task);
    else tasks[index] = task;
    await writeTasks(tasks);
    return tasks;
  });
  pending = work.then(() => undefined, () => undefined);
  return work;
}

export function deletePlannerTask(id: string): Promise<PlannerTask[]> {
  const work = pending.then(async () => {
    const tasks = await readTasks();
    const index = tasks.findIndex(item => item.id === id);
    if (index < 0) throw new Error("待办已不存在，请刷新后重试");
    tasks.splice(index, 1);
    await writeTasks(tasks);
    return tasks;
  });
  pending = work.then(() => undefined, () => undefined);
  return work;
}
