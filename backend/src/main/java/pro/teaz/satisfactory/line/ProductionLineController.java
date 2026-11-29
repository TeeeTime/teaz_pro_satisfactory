package pro.teaz.satisfactory.line;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import pro.teaz.satisfactory.security.CurrentUser;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * The user's library of saved production lines. Every line belongs to the
 * user who saved it; other users' lines answer 404, as if they didn't exist.
 * The config is stored as opaque JSON: the frontend owns its shape.
 */
@RestController
@RequestMapping("/api/lines")
public class ProductionLineController {

	/** Generous for a planner config (a few KB), small enough to keep the table sane. */
	static final int MAX_CONFIG_CHARS = 200_000;

	public record LineRequest(@NotBlank @Size(max = 200) String name, JsonNode config) {
	}

	public record LineSummary(UUID id, String name, String item, Instant updatedAt) {
	}

	public record LineDetail(UUID id, String name, String item, JsonNode config, Instant createdAt, Instant updatedAt) {
	}

	private final ProductionLineRepository repository;
	private final CurrentUser currentUser;
	private final ObjectMapper json;

	public ProductionLineController(ProductionLineRepository repository, CurrentUser currentUser, ObjectMapper json) {
		this.repository = repository;
		this.currentUser = currentUser;
		this.json = json;
	}

	@GetMapping
	public List<LineSummary> list() {
		return repository.findByOwnerIdOrderByUpdatedAtDesc(currentUser.id()).stream()
				.map(l -> new LineSummary(l.getId(), l.getName(), l.getItem(), l.getUpdatedAt()))
				.toList();
	}

	@GetMapping("/{id}")
	public LineDetail get(@PathVariable UUID id) {
		return detail(find(id));
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	@Transactional
	public LineDetail create(@Valid @RequestBody LineRequest request) {
		String config = configText(request);
		ProductionLine line = new ProductionLine(currentUser.id(), request.name().strip(), item(request), config);
		return detail(repository.save(line));
	}

	@PutMapping("/{id}")
	@Transactional
	public LineDetail update(@PathVariable UUID id, @Valid @RequestBody LineRequest request) {
		ProductionLine line = find(id);
		line.update(request.name().strip(), item(request), configText(request));
		return detail(line);
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	@Transactional
	public void delete(@PathVariable UUID id) {
		repository.delete(find(id));
	}

	private ProductionLine find(UUID id) {
		return repository.findByIdAndOwnerId(id, currentUser.id())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Production line not found."));
	}

	private String configText(LineRequest request) {
		if (request.config() == null || !request.config().isObject()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "config must be a JSON object.");
		}
		String text = json.writeValueAsString(request.config());
		if (text.length() > MAX_CONFIG_CHARS) {
			throw new ResponseStatusException(HttpStatus.CONTENT_TOO_LARGE, "Production line is too large to save.");
		}
		return text;
	}

	private static String item(LineRequest request) {
		JsonNode item = request.config().get("item");
		if (item == null || !item.isString() || item.asString().isBlank() || item.asString().length() > 200) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "config.item must name the target item.");
		}
		return item.asString();
	}

	private LineDetail detail(ProductionLine line) {
		return new LineDetail(line.getId(), line.getName(), line.getItem(), json.readTree(line.getConfig()),
				line.getCreatedAt(), line.getUpdatedAt());
	}
}
