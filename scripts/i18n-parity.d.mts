export interface Shape {
  args: Set<string>;
  tags: Set<string>;
  errors: string[];
}

export declare function messageShape(text: string): Shape;
export declare function parityProblems(
  source: string,
  translation: string,
): string[];
