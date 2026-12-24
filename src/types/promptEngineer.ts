export interface PromptEngineerResult {
  originalPrompt: string;
  enhancedPrompt: string;
  role: string;
  objective: string;
  requirements: string[];
  designSpecs: string[];
  technicalSpecs: string[];
  restrictions: string[];
  qualityStandards: string[];
  suggestedStudioTarget?: 'html-studio' | 'video3d' | 'chat';
}
