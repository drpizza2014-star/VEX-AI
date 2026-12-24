export type CreativeEngineStep =
  | 'understand'
  | 'plan'
  | 'method'
  | 'generate'
  | 'validate'
  | 'repair'
  | 'present';

export interface CreativeStepStatus {
  step: CreativeEngineStep;
  label: string;
  detail: string;
  status: 'pending' | 'in_progress' | 'done' | 'repaired' | 'failed';
}

export type CreativeStudioTarget = 'video3d' | 'html-studio' | 'prompt-engineer' | 'chat';

export interface CreativeAnalysis {
  rawPrompt: string;
  cleanedObjective: string;
  inferredTarget: CreativeStudioTarget;
  aesthetic: string;
  tone: string;
  targetAudience: string;
  technicalRequirements: string[];
  explicitUserRequirements: string[];
  inferredEnhancements: string[];
}

export interface Video3DSceneShot {
  id: string;
  title: string;
  summary: string;
  cameraMovement: 'orbit' | 'dolly' | 'pan' | 'crane' | 'spiral' | 'fixed';
  lightingPreset: 'cyber_neon' | 'studio_soft' | 'dramatic_key' | 'sunset_rim' | 'minimal_dark';
  durationSec: number;
  environmentFog: string;
  codeSnippet: string;
}

export interface Video3DStoryPlan {
  totalDurationSec: number;
  overallMood: string;
  colorPalette: string[];
  scenes: Video3DSceneShot[];
}

export interface HtmlSectionInfo {
  id: string;
  name: string;
  description: string;
  selector?: string;
}

export interface HtmlPagePlan {
  filename: string;
  title: string;
  description: string;
  sections: HtmlSectionInfo[];
}

export interface WebsiteProjectPlan {
  projectTitle: string;
  themeStyle: string;
  primaryColor: string;
  accentColor: string;
  pages: HtmlPagePlan[];
  interactiveFeatures: string[];
}
