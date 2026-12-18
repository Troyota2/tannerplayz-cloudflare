# Twenty One sound effects

`gen.py` builds every sound in `public/twenty-one/sounds/` from scratch (tones, filtered noise, sweeps), so there are no samples or licenses involved.

```
pip install numpy scipy        # ffmpeg must be installed too
python3 gen.py ../../public/twenty-one/sounds            # all of them
python3 gen.py ../../public/twenty-one/sounds bust stand # just these keys
```

To use a different sound instead (Mixkit, your own recording), drop an mp3 with the same file name into `public/twenty-one/sounds/`. No code changes needed. `/twenty-one/sounds/` on the site is a soundboard for listening to all of them.
