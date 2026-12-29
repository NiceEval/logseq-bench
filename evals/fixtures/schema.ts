export type Note = { title: string; children?: Note[]; tags?: string[] };
export type Task = {
  title: string;
  status: "todo" | "doing" | "done";
  priority: "low" | "medium" | "high";
  deadline?: string;
  children?: Note[];
};
export type Page = {
  title: string;
  group: string;
  outline: Note[];
  tasks: Task[];
  journal?: string;
};
