// vrfx_dsp — the plain C++ DSP layer that vrfx_core must expose (blueprint: "Getting vrfx_core to compile").
// No JUCE GUI, no plugin wrapper, no allocation inside process(). The native VST3 plugins, native PADLAB
// and PADLAB.Web all call THIS interface, so the sound code is compiled for the web, never rewritten.
#pragma once

namespace vrfx_dsp {

class Device {
public:
    virtual ~Device() = default;
    // Called once before audio starts; may allocate.
    virtual void prepare(double sampleRate, int maxBlockSize) = 0;
    virtual void reset() = 0;
    virtual void noteOn(int midiNote, float velocity01) = 0;
    virtual void noteOff(int midiNote) = 0;
    virtual void setParameter(int id, float value) = 0;
    // Adds into L and R. Must not allocate, lock or do I/O.
    virtual void process(float* left, float* right, int numSamples) = 0;
};

} // namespace vrfx_dsp
