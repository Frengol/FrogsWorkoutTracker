import { useState } from 'react';

import { createDefaultPlateSetup, type PlateSetup } from '@/src/modules/workouts/plate-calculator';
import { PlateCalculatorSheet } from '@/src/modules/workouts/plate-calculator-sheet';
import { fireEvent, render } from '@/tests/utils/render';

const onApply = jest.fn();
const onClose = jest.fn();
let latestSetup: PlateSetup;

function Harness({ initialKg = '100' }: { initialKg?: string }) {
  const [setup, setSetup] = useState(createDefaultPlateSetup);
  latestSetup = setup;

  return (
    <PlateCalculatorSheet
      exerciseName="Supino reto"
      initialKg={initialKg}
      onApply={onApply}
      onClose={onClose}
      onSetupChange={setSetup}
      setLabel="1"
      setup={setup}
      visible
    />
  );
}

const resultText = (screen: ReturnType<typeof render>) =>
  screen.getByTestId('text-plate-calculator-result').props.children;

describe('PlateCalculatorSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens with the set context and the current Kg as a live result', () => {
    const screen = render(<Harness />);

    expect(screen.getByText('Supino reto · Série 1')).toBeTruthy();
    expect(screen.getByTestId('input-plate-calculator-total').props.value).toBe('100');
    expect(resultText(screen)).toBe('Cada lado: 1 × 25 kg + 1 × 15 kg');
    expect(screen.getByText('Total 100 kg = barra 20 kg + 2 × 40 kg')).toBeTruthy();
  });

  it('recalculates while typing the total or the bar', () => {
    const screen = render(<Harness initialKg="" />);

    expect(resultText(screen)).toBe('Digite a carga total para ver a montagem.');
    expect(screen.getByTestId('btn-plate-calculator-apply').props.accessibilityState.disabled).toBe(true);

    fireEvent.changeText(screen.getByTestId('input-plate-calculator-total'), '62,5');
    expect(resultText(screen)).toBe('Cada lado: 1 × 20 kg + 1 × 1,25 kg');

    fireEvent.changeText(screen.getByTestId('input-plate-calculator-bar'), '10');
    expect(resultText(screen)).toBe('Cada lado: 1 × 25 kg + 1 × 1,25 kg');

    fireEvent.changeText(screen.getByTestId('input-plate-calculator-total'), '20,5,');
    expect(screen.getByText('Use kg com até 3 casas decimais.')).toBeTruthy();
    expect(screen.getByTestId('btn-plate-calculator-apply').props.accessibilityState.disabled).toBe(true);
  });

  it('shows bar-only, below-bar, impossible and capacity states', () => {
    const screen = render(<Harness />);
    const total = screen.getByTestId('input-plate-calculator-total');

    fireEvent.changeText(total, '20');
    expect(resultText(screen)).toBe('Só a barra: 20 kg');
    fireEvent.changeText(total, '15');
    expect(resultText(screen)).toBe('O total é menor que a barra.');
    fireEvent.changeText(total, '300');
    expect(resultText(screen)).toBe('Não dá para montar esse total com as anilhas marcadas.');

    fireEvent.changeText(screen.getByTestId('input-plate-calculator-custom'), '0,001');
    fireEvent.press(screen.getByTestId('btn-plate-calculator-add'));
    fireEvent.changeText(total, '120,002');
    expect(resultText(screen)).toBe('Conta grande demais para estes pesos. Remova anilhas muito fracionadas.');
  });

  it('changes pairs with the steppers and keeps them in the shared setup', () => {
    const screen = render(<Harness />);

    fireEvent.press(screen.getByTestId('btn-plate-calculator-minus-25000'));
    expect(screen.getByTestId('text-plate-calculator-pairs-25000').props.children).toBe(0);
    expect(resultText(screen)).toBe('Cada lado: 1 × 20 kg + 1 × 15 kg + 1 × 5 kg');

    fireEvent.press(screen.getByTestId('btn-plate-calculator-plus-20000'));
    expect(resultText(screen)).toBe('Cada lado: 2 × 20 kg');
    expect(latestSetup.plates.find((plate) => plate.grams === 20000)?.pairs).toBe(2);
    expect(screen.getByTestId('btn-plate-calculator-minus-25000').props.accessibilityState.disabled).toBe(true);
  });

  it('adds a custom plate only when its weight is valid', () => {
    const screen = render(<Harness />);
    const custom = screen.getByTestId('input-plate-calculator-custom');

    fireEvent.changeText(custom, 'abc');
    expect(screen.getByTestId('btn-plate-calculator-add').props.accessibilityState.disabled).toBe(true);

    fireEvent.changeText(custom, '4');
    fireEvent.press(screen.getByTestId('btn-plate-calculator-add'));
    expect(screen.getByTestId('text-plate-calculator-pairs-4000').props.children).toBe(1);
    expect(screen.getByTestId('input-plate-calculator-custom').props.value).toBe('');
  });

  it('applies the exact total as Kg text and closes from X or the backdrop', () => {
    const screen = render(<Harness />);

    fireEvent.changeText(screen.getByTestId('input-plate-calculator-total'), '82,5');
    fireEvent.press(screen.getByTestId('btn-plate-calculator-apply'));
    expect(onApply).toHaveBeenCalledWith('82.5');

    fireEvent.press(screen.getByTestId('btn-plate-calculator-close'));
    fireEvent.press(screen.getByTestId('modal-plate-calculator-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
