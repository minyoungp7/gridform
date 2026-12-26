"""Exact, channel-normalized scoring for verified project frames. No demo inputs."""
from fractions import Fraction as F

from .engine import rounded, ValidationError
from .measurements import channel_score


def shares(shots, requested):
    present = {s['channel'] for s in shots}
    if type(requested) is not int or not 0 <= requested <= 100:
        raise ValidationError('Use a whole video percentage from 0 to 100.')
    if len(present) == 1:
        if requested != (100 if 'vertical' in present else 0):
            raise ValidationError('MISSING_COVERAGE: set the missing channel weight to zero.')
        return [requested]
    return sorted({30,60,80,requested})


def rank(rows, layouts, shots, frames, share):
    """frames maps each sponsor/zone to one ordered list for a single crop scenario."""
    shares(shots,share)
    weights = {'vertical':F(share,100), 'photo':F(100-share,100)}
    sponsors = [r['sponsor_id'] for r in rows]
    priorities = {r['sponsor_id']:int(r['priority']) for r in rows}
    limits = {r['sponsor_id']:F(r['max_loss_points']) for r in rows}
    scores, stats = {}, {}
    for pair, results in frames.items():
        if len(results) != len(shots):
            raise ValidationError('RENDER_ERROR: incomplete shot pack.')
        stats[pair] = {}
        scores[pair] = F(0)
        for channel, importance in weights.items():
            samples = [dict(result,weight=shot.get('duration_ms',1))
                       for result,shot in zip(results,shots) if shot['channel']==channel]
            if not samples and not importance:
                continue
            score = channel_score(samples)
            stats[pair][channel] = dict(score=rounded(score),total=sum(f['weight'] for f in samples),
                                        passing=sum(f['weight'] for f in samples if f['pass']))
            scores[pair] += importance * score

    def blended(layout):
        return {s:scores[s+'/'+layout[s]] for s in sponsors}

    baseline = layouts[0]
    before = blended(baseline)
    options, eligible = [], []
    for index, layout in enumerate(layouts):
        current = blended(layout)
        total = sum(current[s]*priorities[s] for s in sponsors)/sum(priorities.values())
        losses = [f"{s} loses {rounded(before[s]-current[s]):g} points (limit {float(limits[s]):g})."
                  for s in sponsors if before[s]-current[s] > limits[s]]
        moves = sum(layout[s]!=baseline[s] for s in sponsors)
        if not losses:
            eligible.append((-total,moves,tuple(layout[s] for s in sponsors),index))
        if index == 0:
            baseline_total = total
        options.append(dict(layout=layout,score=rounded(total),delta=rounded(total-baseline_total),reasons=losses,
                            sponsors={s:dict(score=rounded(current[s]),delta=rounded(current[s]-before[s]),
                                             channels=stats[s+'/'+layout[s]]) for s in sponsors}))
    return dict(share=share,winner=min(eligible)[-1],options=options)


def classify_delta(old,new):
    if not old['render_ok'] or not new['render_ok']:
        raise ValidationError('RENDER_ERROR: no valid comparison.')
    if old['pass'] != new['pass']:
        return 'gain' if new['pass'] else 'loss'
    return 'kept' if new['pass'] else 'missed'
