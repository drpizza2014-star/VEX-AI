export interface ProjectTask {
  id: string;
  title: string;
  status: 'pending' | 'completed';
  updatedAt: string;
}

export interface ProjectDecision {
  id: string;
  text: string;
  createdAt: string;
}

export interface ProjectMemoryRecord {
  id: string;
  name: string;
  summary: string;
  requirements: string[];
  languages: string[];
  folderStructure: string[];
  decisions: ProjectDecision[];
  tasks: ProjectTask[];
  autoInject: boolean;
  createdAt: string;
  updatedAt: string;
  lastResumedAt?: string;
}
