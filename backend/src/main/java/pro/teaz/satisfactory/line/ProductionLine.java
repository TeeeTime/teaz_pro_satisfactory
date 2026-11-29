package pro.teaz.satisfactory.line;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;

/** A user's saved production line. See V1__init.sql. */
@Entity
public class ProductionLine {

	@Id
	private UUID id;

	@Column(nullable = false)
	private String ownerId;

	@Column(nullable = false)
	private String name;

	@Column(nullable = false)
	private String item;

	@Column(nullable = false)
	private String config;

	@Column(nullable = false)
	private Instant createdAt;

	@Column(nullable = false)
	private Instant updatedAt;

	protected ProductionLine() {
	}

	public ProductionLine(String ownerId, String name, String item, String config) {
		this.id = UUID.randomUUID();
		this.ownerId = ownerId;
		this.createdAt = Instant.now();
		update(name, item, config);
	}

	public void update(String name, String item, String config) {
		this.name = name;
		this.item = item;
		this.config = config;
		this.updatedAt = Instant.now();
	}

	public UUID getId() {
		return id;
	}

	public String getOwnerId() {
		return ownerId;
	}

	public String getName() {
		return name;
	}

	public String getItem() {
		return item;
	}

	public String getConfig() {
		return config;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}

	public Instant getUpdatedAt() {
		return updatedAt;
	}
}
