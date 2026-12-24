export interface HtmlStudioFile {
  name: string; // e.g. 'index.html', 'about.html', 'styles.css', 'app.js'
  content: string;
  language: 'html' | 'css' | 'javascript' | 'json' | 'markdown';
}

export interface HtmlStudioSection {
  id: string; // e.g. 'nav', 'hero', 'features', 'interactive', 'pricing', 'contact', 'footer'
  name: string;
  description: string;
}

export interface HtmlStudioProject {
  id: string;
  title: string;
  description: string;
  files: HtmlStudioFile[];
  features: string[];
  sections?: HtmlStudioSection[];
  activePage?: string;
  themeStyle?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HtmlStudioMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  project?: HtmlStudioProject;
  repairedWarnings?: string[];
}
