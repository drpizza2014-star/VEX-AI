export interface HtmlStudioFile {
  name: string; // e.g. 'index.html', 'styles.css', 'script.js'
  content: string;
  language: 'html' | 'css' | 'javascript' | 'json' | 'markdown';
}

export interface HtmlStudioProject {
  id: string;
  title: string;
  description: string;
  files: HtmlStudioFile[];
  features: string[];
  createdAt: string;
  updatedAt: string;
}

export interface HtmlStudioMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  project?: HtmlStudioProject;
}
