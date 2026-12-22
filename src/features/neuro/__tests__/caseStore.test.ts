import { caseStore } from "@/features/neuro/caseStore";

beforeEach(() => caseStore.reset());

const blank = (encounterId: string, label: string) => ({ encounterId, label, text: "", manual: {} });

describe("neurology case store", () => {
  it("keeps each encounter's case apart and brings it back on return", () => {
    caseStore.open("enc-a", "Asha Rao");
    caseStore.setText("Right hemiparesis.");
    caseStore.setLogic("stroke_type", true);

    caseStore.open("enc-b", "Ravi Nair");
    expect(caseStore.get()).toEqual(blank("enc-b", "Ravi Nair"));
    caseStore.append("Ptosis.");

    caseStore.open("enc-a", "Asha Rao");
    expect(caseStore.get()).toEqual({
      encounterId: "enc-a",
      label: "Asha Rao",
      text: "Right hemiparesis.",
      manual: { stroke_type: true },
    });
    caseStore.open("enc-b", "Ravi Nair");
    expect(caseStore.get().text).toBe("Ptosis.");
  });

  it("reopening an encounter with a new label keeps its text", () => {
    caseStore.open("enc-a", "");
    caseStore.setText("Right hemiparesis.");
    caseStore.open("enc-a", "Asha Rao");
    expect(caseStore.get()).toMatchObject({ label: "Asha Rao", text: "Right hemiparesis." });
  });

  it("append adds each finding to the open case as its own sentence", () => {
    caseStore.open("enc-a", "Asha Rao");
    caseStore.append("Ptosis.");
    caseStore.append("Diplopia.");
    expect(caseStore.get().text).toBe("Ptosis. Diplopia.");
  });

  it("clear empties only the open case and keeps it with its patient", () => {
    caseStore.open("enc-a", "Asha Rao");
    caseStore.setText("Right hemiparesis.");
    caseStore.open("enc-b", "Ravi Nair");
    caseStore.setText("Ptosis.");
    caseStore.setLogic("stroke_type", false);

    caseStore.clear();
    expect(caseStore.get()).toEqual(blank("enc-b", "Ravi Nair"));
    caseStore.open("enc-a", "Asha Rao");
    expect(caseStore.get().text).toBe("Right hemiparesis.");
  });

  it("ignores writes while no encounter is open", () => {
    caseStore.setText("Right hemiparesis.");
    caseStore.append("Ptosis.");
    caseStore.setLogic("stroke_type", true);
    expect(caseStore.get()).toEqual(blank("", ""));
    caseStore.open("", "Asha Rao");
    expect(caseStore.get()).toEqual(blank("", ""));
  });

  it("reset forgets every case and which encounter was open, and tells subscribers", () => {
    caseStore.open("enc-a", "Asha Rao");
    caseStore.setText("Right hemiparesis.");
    const listener = jest.fn();
    const unsubscribe = caseStore.subscribe(listener);

    caseStore.reset();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(caseStore.get()).toEqual(blank("", ""));
    caseStore.setText("Typed after sign-out.");
    caseStore.open("enc-a", "Asha Rao");
    expect(caseStore.get().text).toBe("");
    unsubscribe();
  });

  it("keeps the same snapshot until something changes (useSyncExternalStore contract)", () => {
    caseStore.open("enc-a", "Asha Rao");
    const listener = jest.fn();
    const unsubscribe = caseStore.subscribe(listener);
    const first = caseStore.get();

    caseStore.open("enc-a", "Asha Rao"); // same encounter, same label: no change
    expect(caseStore.get()).toBe(first);
    expect(listener).not.toHaveBeenCalled();

    caseStore.setText("Ptosis.");
    expect(caseStore.get()).not.toBe(first);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
