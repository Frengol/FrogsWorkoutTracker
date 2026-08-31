import { exerciseCatalog, workoutLibrary } from '@/src/shared/content/library-content';

describe('library content', () => {
  it('loads the exercise catalog in PT-BR with stable slugs', () => {
    expect(exerciseCatalog).toHaveLength(313);
    expect(exerciseCatalog.every((entry) => entry.name.trim().length > 0)).toBe(true);
    expect(exerciseCatalog.every((entry) => entry.slug.trim().length > 0)).toBe(true);
    expect(new Set(exerciseCatalog.map((entry) => entry.slug)).size).toBe(313);
    expect(exerciseCatalog.some((entry) => entry.slug.startsWith('custom-'))).toBe(false);
  });

  it('only references existing exercise slugs inside built-in workouts', () => {
    const knownSlugs = new Set(exerciseCatalog.map((entry) => entry.slug));

    const missingReferences = workoutLibrary.flatMap((workout) =>
      workout.exercises
        .filter((exercise) => !knownSlugs.has(exercise.exerciseSlug))
        .map((exercise) => `${workout.name} -> ${exercise.exerciseSlug}`),
    );

    expect(missingReferences).toEqual([]);
  });

  it('does not ship built-in saved workout routines', () => {
    expect(workoutLibrary).toEqual([]);
  });

  it('uses Barra W (EZ) display copy while keeping the stable ez_bar equipment id', () => {
    const ezBarExercises = exerciseCatalog.filter((entry) => entry.equipment === 'ez_bar');
    const exerciseBySlug = new Map(exerciseCatalog.map((entry) => [entry.slug, entry]));

    expect(ezBarExercises.length).toBeGreaterThan(0);
    expect(exerciseCatalog.some((entry) => /barra EZ/i.test(entry.name))).toBe(false);
    expect(exerciseBySlug.get('ez-bar-curl')).toMatchObject({
      name: 'Rosca com barra W (EZ)',
      equipment: 'ez_bar',
    });
    expect(exerciseBySlug.get('reverse-ez-curl')).toMatchObject({
      name: 'Rosca inversa com barra W (EZ)',
      equipment: 'ez_bar',
    });
  });

  it('supports plate as the runtime equipment id for plate-only exercises', () => {
    const exerciseBySlug = new Map(exerciseCatalog.map((entry) => [entry.slug, entry]));

    expect(exerciseBySlug.get('plate-pinch-hold')).toMatchObject({
      name: 'Pegada pinça com anilhas',
      equipment: 'plate',
    });
    expect(exerciseBySlug.get('plate-pinch-hold')?.instructions).toMatch(/segure/i);
    expect(exerciseBySlug.get('plate-loaded-chest-press')).toMatchObject({
      name: 'Supino reto articulado',
      equipment: 'machine',
    });
  });

  it('includes the plate-loaded Bulgarian split squat as a machine exercise', () => {
    const exerciseBySlug = new Map(exerciseCatalog.map((entry) => [entry.slug, entry]));

    expect(exerciseBySlug.get('plate-loaded-bulgarian-split-squat')).toMatchObject({
      name: 'Agachamento búlgaro articulado',
      aliases: ['Plate-Loaded Bulgarian Split Squat', 'Lever Bulgarian Split Squat', 'Machine Bulgarian Split Squat'],
      muscleGroup: 'glutes',
      secondaryMuscles: ['quads'],
      equipment: 'machine',
      modality: 'strength',
    });
  });

  it('includes the latest editorial machine and cable additions', () => {
    const exerciseBySlug = new Map(exerciseCatalog.map((entry) => [entry.slug, entry]));

    expect(exerciseBySlug.get('lean-away-cable-lateral-raise')).toMatchObject({
      name: 'Elevação lateral inclinada na polia',
      aliases: [
        'Lean-Away Cable Lateral Raise',
        'Leaning Cable Lateral Raise',
        'Cable Lean-Away Lateral Raise',
      ],
      muscleGroup: 'shoulders',
      secondaryMuscles: ['triceps'],
      equipment: 'cable',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('machine-seated-row')).toMatchObject({
      name: 'Remada baixa na máquina',
      aliases: ['Machine Seated Row', 'Seated Row Machine', 'Machine Row'],
      muscleGroup: 'back',
      secondaryMuscles: ['biceps'],
      equipment: 'machine',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('machine-row')).toMatchObject({
      name: 'Remada na máquina',
      aliases: expect.arrayContaining(['Machine Row', 'Seated Machine Row']),
      muscleGroup: 'back',
      secondaryMuscles: ['biceps'],
      equipment: 'machine',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('machine-bent-over-row')).toMatchObject({
      name: 'Remada curvada na máquina',
      aliases: ['Machine Bent-Over Row', 'Bent-Over Row Machine', 'Machine Supported Row'],
      muscleGroup: 'back',
      secondaryMuscles: ['biceps'],
      equipment: 'machine',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('single-arm-plate-loaded-row')).toMatchObject({
      name: 'Remada serrote articulada',
      aliases: ['Single-Arm Plate-Loaded Row', 'Single-Arm Lever Row'],
      muscleGroup: 'back',
      secondaryMuscles: ['biceps'],
      equipment: 'machine',
      modality: 'strength',
    });
  });

  it('keeps corrected display names with legacy names available only as search aliases', () => {
    const exerciseBySlug = new Map(exerciseCatalog.map((entry) => [entry.slug, entry]));

    expect(exerciseBySlug.get('dumbbell-fly')).toMatchObject({
      name: 'Crucifixo reto com halteres',
      aliases: expect.arrayContaining(['Crucifixo com halteres']),
    });
    expect(exerciseBySlug.get('dumbbell-romanian-deadlift')).toMatchObject({
      name: 'Levantamento terra com halteres',
      aliases: expect.arrayContaining(['Levantamento terra romeno com halteres']),
    });
    expect(exerciseBySlug.get('triangle-grip-lat-pulldown')).toMatchObject({
      name: 'Puxada alta com triângulo',
      aliases: expect.arrayContaining(['Puxada alta triângulo']),
    });
    expect(exerciseBySlug.get('plate-loaded-row')).toMatchObject({
      name: 'Remada articulada',
      aliases: expect.arrayContaining(['Remada alta articulada']),
    });
    expect(exerciseBySlug.get('underhand-plate-loaded-row')).toMatchObject({
      name: 'Remada supinada articulada',
      aliases: expect.arrayContaining(['Remada alta supinada articulada']),
    });
    expect(exerciseBySlug.get('machine-row')).toMatchObject({
      name: 'Remada na máquina',
      aliases: expect.arrayContaining(['Remada alta na máquina']),
    });
  });

  it('classifies adductor and abductor machines without inflating unrelated secondary muscles', () => {
    const exerciseBySlug = new Map(exerciseCatalog.map((entry) => [entry.slug, entry]));

    expect(exerciseBySlug.get('seated-hip-abduction-machine')).toMatchObject({
      name: 'Cadeira abdutora',
      muscleGroup: 'glutes',
      secondaryMuscles: [],
    });
    expect(exerciseBySlug.get('plate-loaded-hip-abduction')).toMatchObject({
      name: 'Abdutora articulada',
      muscleGroup: 'glutes',
      secondaryMuscles: [],
    });
    expect(exerciseBySlug.get('seated-hip-adduction-machine')).toMatchObject({
      name: 'Cadeira adutora',
      muscleGroup: 'adductors',
      secondaryMuscles: [],
    });
    expect(exerciseBySlug.get('plate-loaded-hip-adduction')).toMatchObject({
      name: 'Adutora articulada',
      muscleGroup: 'adductors',
      secondaryMuscles: [],
    });
  });

  it('includes the approved Brazilian catalog additions with distinct identities', () => {
    const exerciseBySlug = new Map(exerciseCatalog.map((entry) => [entry.slug, entry]));

    expect(exerciseBySlug.get('push-up')).toMatchObject({
      name: 'Flexão de braço',
      muscleGroup: 'chest',
      secondaryMuscles: ['triceps', 'shoulders'],
      equipment: 'bodyweight',
      modality: 'bodyweight',
    });
    expect(exerciseBySlug.get('dumbbell-shrug')).toMatchObject({
      name: 'Encolhimento com halteres',
      muscleGroup: 'shoulders',
      secondaryMuscles: ['back', 'forearms'],
      equipment: 'dumbbell',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('floor-crunch')).toMatchObject({
      name: 'Abdominal supra no solo',
      muscleGroup: 'core',
      secondaryMuscles: [],
      equipment: 'bodyweight',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('vertical-leg-press')).toMatchObject({
      name: 'Leg press vertical',
      muscleGroup: 'quads',
      secondaryMuscles: ['glutes'],
      equipment: 'machine',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('smith-machine-hip-thrust')).toMatchObject({
      name: 'Elevação pélvica no smith',
      muscleGroup: 'glutes',
      secondaryMuscles: ['hamstrings'],
      equipment: 'smith_machine',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('smith-machine-shoulder-press')).toMatchObject({
      name: 'Desenvolvimento no smith',
      muscleGroup: 'shoulders',
      secondaryMuscles: ['triceps'],
      equipment: 'smith_machine',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('single-leg-45-degree-leg-press')).toMatchObject({
      name: 'Leg press 45 unilateral',
      muscleGroup: 'quads',
      secondaryMuscles: ['glutes'],
      equipment: 'machine',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('abdominal-rower')).toMatchObject({
      name: 'Abdominal remador',
      muscleGroup: 'core',
      secondaryMuscles: [],
      equipment: 'bodyweight',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('single-leg-glute-bridge')).toMatchObject({
      name: 'Ponte de glúteos unilateral',
      muscleGroup: 'glutes',
      secondaryMuscles: ['hamstrings'],
      equipment: 'bodyweight',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('smith-machine-stiff-leg-deadlift')).toMatchObject({
      name: 'Stiff no smith',
      muscleGroup: 'hamstrings',
      secondaryMuscles: ['glutes'],
      equipment: 'smith_machine',
      modality: 'strength',
    });
    expect(exerciseBySlug.get('machine-pullover')).toMatchObject({
      name: 'Pullover na máquina',
      muscleGroup: 'back',
      secondaryMuscles: ['chest'],
      equipment: 'machine',
      modality: 'strength',
    });
  });

  it('keeps Brazilian search aliases on their canonical exercises', () => {
    const exerciseBySlug = new Map(exerciseCatalog.map((entry) => [entry.slug, entry]));

    expect(exerciseBySlug.get('lat-pulldown')?.aliases).toEqual(
      expect.arrayContaining(['Puxada frontal', 'Pulley frente']),
    );
    expect(exerciseBySlug.get('cable-pushdown')?.aliases).toContain('Tríceps pulley');
    expect(exerciseBySlug.get('incline-dumbbell-curl')?.aliases).toContain('Rosca 45°');
    expect(exerciseBySlug.get('cable-kickback')?.aliases).toContain('Glúteo na polia');
  });
});
